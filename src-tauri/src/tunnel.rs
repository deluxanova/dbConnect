use serde::Serialize;
use std::net::TcpListener;
use std::process::Stdio;
use std::time::Duration;

use crate::error::AppError;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TunnelStatus {
    Disconnected,
    Connecting,
    Connected { local_port: u16 },
    Error { message: String },
}

pub struct TunnelHandle {
    /// None represents a handle with no live process — e.g. a persisted Error status
    /// from a failed connect attempt, kept around so it isn't clobbered by the next
    /// status refresh.
    pub pid: Option<i32>,
    pub local_port: u16,
    pub status: TunnelStatus,
    /// Present only for ClickHouse Bastion-mode connections — the remote kubectl
    /// port-forward process and what's needed to kill it later.
    pub remote: Option<RemoteProcess>,
}

/// A process running on the bastion (not locally) that this app started and is
/// responsible for killing — currently only the ClickHouse Bastion-mode kubectl
/// port-forward.
pub struct RemoteProcess {
    pub remote_pid: u32,
    pub bastion_host: String,
    pub bastion_port: Option<u16>,
    pub bastion_ssh_user: String,
    pub pem_file: String,
}

pub struct SpawnParams<'a> {
    pub local_port: u16,
    pub remote_host: &'a str,
    pub remote_port: u16,
    pub ssh_username: &'a str,
    pub bastion_host: &'a str,
    pub bastion_port: Option<u16>,
    pub identity_file: Option<&'a str>,
}

pub struct RemoteSpawnParams<'a> {
    pub bastion_host: &'a str,
    pub bastion_port: Option<u16>,
    pub bastion_ssh_user: &'a str,
    pub pem_file: &'a str,
    pub k8s_service: &'a str,
    pub k8s_service_port: u16,
    pub ch_port: u16,
}

pub fn is_port_available(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

pub fn find_next_free_port(start: u16) -> u16 {
    let mut port = start;
    while !is_port_available(port) {
        port = port.saturating_add(1);
    }
    port
}

fn build_ssh_args(params: &SpawnParams) -> Vec<String> {
    let mut args = vec![
        "-f".to_string(),
        "-N".to_string(),
        "-L".to_string(),
        format!(
            "{}:{}:{}",
            params.local_port, params.remote_host, params.remote_port
        ),
        format!("{}@{}", params.ssh_username, params.bastion_host),
    ];
    if let Some(port) = params.bastion_port {
        if port != 22 {
            args.push("-p".to_string());
            args.push(port.to_string());
        }
    }
    if let Some(identity) = params.identity_file {
        if !identity.is_empty() {
            args.push("-i".to_string());
            args.push(identity.to_string());
        }
    }
    args.extend([
        "-o".to_string(),
        "ExitOnForwardFailure=yes".to_string(),
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=accept-new".to_string(),
        "-o".to_string(),
        "BatchMode=yes".to_string(),
    ]);
    args
}

/// Human-readable ssh command for display/copy purposes (no secrets involved).
pub fn launch_command_string(params: &SpawnParams) -> String {
    let args = build_ssh_args(params);
    format!("ssh {}", args.join(" "))
}

/// Finds the pid of an `ssh` process whose command line mentions the given local
/// port (i.e. its `-L <local_port>:...` forward). Equivalent to `ps -e | grep
/// <local_port>` filtered down to ssh. Used both to adopt a tunnel's pid right after
/// spawning it and to find/kill whatever is holding a local port, without relying on
/// `lsof` (which can be flaky/permission-gated) or probing the tunnel end-to-end.
pub fn find_ssh_pid_for_port(local_port: u16) -> Option<i32> {
    let output = std::process::Command::new("ps")
        .args(["-e", "-o", "pid=,command="])
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    // Anchored to the "-L <port>:" forward spec, not a bare port substring — a bare
    // substring match would also hit a *different* connection's ssh line whenever its
    // remote port (commonly 5432 for everyone) or a longer port number happens to
    // contain these digits, killing the wrong tunnel.
    let needle = format!("-L {local_port}:");
    text.lines().find_map(|line| {
        if line.contains("ssh") && line.contains(&needle) {
            line.trim_start().split_whitespace().next()?.parse::<i32>().ok()
        } else {
            None
        }
    })
}

pub async fn spawn_tunnel(params: SpawnParams<'_>) -> Result<TunnelHandle, AppError> {
    if !is_port_available(params.local_port) {
        return Err(AppError::PortInUse(params.local_port));
    }

    let args = build_ssh_args(&params);
    let output = tokio::process::Command::new("ssh")
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| AppError::Tunnel(format!("failed to spawn ssh: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let reason = stderr
            .lines()
            .last()
            .unwrap_or("ssh exited with an error")
            .to_string();
        return Err(AppError::Tunnel(reason));
    }

    // ssh reported success (and, with ExitOnForwardFailure=yes, only does so once the
    // local forward is bound) — trust it and show connected. The pid is best-effort,
    // used only for the kill button; not finding it isn't a connection failure since
    // the remote side may have nothing listening yet (e.g. tunnel opened ahead of a
    // notebook session that will connect through it later).
    let pid = find_ssh_pid_for_port(params.local_port);

    Ok(TunnelHandle {
        pid,
        local_port: params.local_port,
        status: TunnelStatus::Connected {
            local_port: params.local_port,
        },
        remote: None,
    })
}

/// Builds the remote-side shell command run inside the bastion session — starts
/// kubectl port-forward detached from the ssh session's lifetime and prints its pid.
fn build_kubectl_remote_command(k8s_service: &str, k8s_service_port: u16, ch_port: u16) -> String {
    format!(
        "nohup kubectl port-forward service/{k8s_service} {ch_port}:{k8s_service_port} \
         </dev/null >/tmp/connmanager-kubectl-{ch_port}.log 2>&1 & echo $!"
    )
}

/// Builds the outer `ssh` argv used to run the kubectl command non-interactively. Unlike
/// `build_ssh_args`, this is a foreground, output-capturing exec (no -f/-N/-L) — the
/// backgrounding happens on the *remote* shell via `nohup ... &`, not via ssh itself.
fn build_remote_ssh_args(params: &RemoteSpawnParams) -> Vec<String> {
    let mut args = vec![format!("{}@{}", params.bastion_ssh_user, params.bastion_host)];
    if let Some(port) = params.bastion_port {
        if port != 22 {
            args.push("-p".to_string());
            args.push(port.to_string());
        }
    }
    args.push("-i".to_string());
    args.push(params.pem_file.to_string());
    args.extend([
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=accept-new".to_string(),
        "-o".to_string(),
        "BatchMode=yes".to_string(),
    ]);
    args.push(build_kubectl_remote_command(
        params.k8s_service,
        params.k8s_service_port,
        params.ch_port,
    ));
    args
}

/// Parses the trailing `echo $!` line out of the remote command's stdout.
fn parse_remote_pid(stdout: &str) -> Option<u32> {
    stdout.lines().rev().find_map(|l| l.trim().parse::<u32>().ok())
}

/// Starts the remote kubectl port-forward on the bastion (ClickHouse Bastion mode only)
/// and returns its remote pid, parsed from the command's captured stdout.
pub async fn spawn_remote_port_forward(params: RemoteSpawnParams<'_>) -> Result<u32, AppError> {
    // Best-effort cleanup of anything left over from a crashed prior session, scoped
    // tightly to this exact service+port so it can't touch an unrelated process.
    let cleanup_args = {
        let mut args = vec![format!("{}@{}", params.bastion_ssh_user, params.bastion_host)];
        if let Some(port) = params.bastion_port {
            if port != 22 {
                args.push("-p".to_string());
                args.push(port.to_string());
            }
        }
        args.push("-i".to_string());
        args.push(params.pem_file.to_string());
        args.extend(["-o".to_string(), "ConnectTimeout=10".to_string(), "-o".to_string(), "BatchMode=yes".to_string()]);
        args.push(format!(
            "pkill -f 'kubectl port-forward service/{} {}:' 2>/dev/null || true",
            params.k8s_service, params.ch_port
        ));
        args
    };
    let _ = tokio::process::Command::new("ssh")
        .args(&cleanup_args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;

    let args = build_remote_ssh_args(&params);
    let output = tokio::process::Command::new("ssh")
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| AppError::Tunnel(format!("failed to spawn remote ssh: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let reason = stderr
            .lines()
            .last()
            .unwrap_or("remote ssh exited with an error")
            .to_string();
        return Err(AppError::Tunnel(format!("remote port-forward: {reason}")));
    }

    parse_remote_pid(&String::from_utf8_lossy(&output.stdout))
        .ok_or_else(|| AppError::Tunnel("remote port-forward: could not determine remote pid".into()))
}

/// Kills the remote kubectl port-forward via a fresh ssh call. Best-effort — a slow or
/// unreachable bastion shouldn't block the local disconnect from completing.
pub async fn kill_remote_port_forward(remote: &RemoteProcess) -> Result<(), AppError> {
    let mut args = vec![format!("{}@{}", remote.bastion_ssh_user, remote.bastion_host)];
    if let Some(port) = remote.bastion_port {
        if port != 22 {
            args.push("-p".to_string());
            args.push(port.to_string());
        }
    }
    args.push("-i".to_string());
    args.push(remote.pem_file.clone());
    args.extend(["-o".to_string(), "ConnectTimeout=10".to_string(), "-o".to_string(), "BatchMode=yes".to_string()]);
    args.push(format!("kill {} 2>/dev/null || true", remote.remote_pid));
    let _ = tokio::process::Command::new("ssh")
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;
    Ok(())
}

pub fn is_pid_alive(pid: i32) -> bool {
    nix::sys::signal::kill(nix::unistd::Pid::from_raw(pid), None).is_ok()
}

pub async fn poll_tunnel(handle: &TunnelHandle) -> TunnelStatus {
    let Some(pid) = handle.pid else {
        // no live process to poll (e.g. a persisted error entry) — leave status as-is
        return handle.status.clone();
    };
    if !is_pid_alive(pid) {
        return TunnelStatus::Error {
            message: "tunnel process exited".into(),
        };
    }
    TunnelStatus::Connected {
        local_port: handle.local_port,
    }
}

pub async fn kill_tunnel(handle: &TunnelHandle) -> Result<(), AppError> {
    if let Some(pid) = handle.pid {
        kill_pid(pid).await?;
    }
    if let Some(remote) = &handle.remote {
        kill_remote_port_forward(remote).await?;
    }
    Ok(())
}

/// Kills a process by pid, regardless of whether the app spawned it or is tracking
/// it — used to force-free a local port that has something listening on it (e.g. a
/// tunnel started outside the app, or left running from a previous session).
pub async fn kill_pid(pid: i32) -> Result<(), AppError> {
    let raw = nix::unistd::Pid::from_raw(pid);
    if nix::sys::signal::kill(raw, nix::sys::signal::Signal::SIGTERM).is_err() {
        return Ok(()); // already gone
    }
    for _ in 0..15 {
        if !is_pid_alive(pid) {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let _ = nix::sys::signal::kill(raw, nix::sys::signal::Signal::SIGKILL);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_expected_command_default_port_no_identity() {
        let params = SpawnParams {
            local_port: 5433,
            remote_host: "db.internal.example.com",
            remote_port: 5432,
            ssh_username: "jdoe",
            bastion_host: "bastion.dev.example.com",
            bastion_port: None,
            identity_file: None,
        };
        let cmd = launch_command_string(&params);
        assert_eq!(
            cmd,
            "ssh -f -N -L 5433:db.internal.example.com:5432 jdoe@bastion.dev.example.com \
             -o ExitOnForwardFailure=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
        );
    }

    #[test]
    fn includes_port_flag_only_when_non_default() {
        let params = SpawnParams {
            local_port: 5433,
            remote_host: "db.internal.example.com",
            remote_port: 5432,
            ssh_username: "jdoe",
            bastion_host: "bastion.prod.example.com",
            bastion_port: Some(2222),
            identity_file: Some("/Users/jdoe/.ssh/id_ed25519"),
        };
        let cmd = launch_command_string(&params);
        assert!(cmd.contains("-p 2222"));
        assert!(cmd.contains("-i /Users/jdoe/.ssh/id_ed25519"));

        let default_port_params = SpawnParams {
            bastion_port: Some(22),
            ..params
        };
        assert!(!launch_command_string(&default_port_params).contains("-p "));
    }

    #[test]
    fn free_port_finder_skips_occupied_ports() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let occupied = listener.local_addr().unwrap().port();
        assert!(!is_port_available(occupied));
        let found = find_next_free_port(occupied);
        assert_ne!(found, occupied);
        assert!(is_port_available(found));
    }

    #[test]
    fn builds_expected_kubectl_remote_command() {
        let cmd = build_kubectl_remote_command("rmn-clickhouse", 8123, 8125);
        assert_eq!(
            cmd,
            "nohup kubectl port-forward service/rmn-clickhouse 8125:8123 \
             </dev/null >/tmp/connmanager-kubectl-8125.log 2>&1 & echo $!"
        );
    }

    #[test]
    fn builds_expected_remote_ssh_args_default_port() {
        let params = RemoteSpawnParams {
            bastion_host: "bastion.dev.example.com",
            bastion_port: None,
            bastion_ssh_user: "ubuntu",
            pem_file: "/Users/jdoe/.ssh/bastion.pem",
            k8s_service: "rmn-clickhouse",
            k8s_service_port: 8123,
            ch_port: 8125,
        };
        let args = build_remote_ssh_args(&params);
        assert_eq!(args[0], "ubuntu@bastion.dev.example.com");
        assert!(!args.contains(&"-f".to_string()));
        assert!(!args.contains(&"-N".to_string()));
        assert!(!args.contains(&"-L".to_string()));
        assert!(!args.contains(&"-p".to_string()));
        assert_eq!(args.last().unwrap(), &build_kubectl_remote_command("rmn-clickhouse", 8123, 8125));
    }

    #[test]
    fn includes_port_flag_only_when_non_default_for_remote() {
        let params = RemoteSpawnParams {
            bastion_host: "bastion.prod.example.com",
            bastion_port: Some(2222),
            bastion_ssh_user: "ubuntu",
            pem_file: "/Users/jdoe/.ssh/bastion.pem",
            k8s_service: "rmn-clickhouse",
            k8s_service_port: 8123,
            ch_port: 8125,
        };
        let args = build_remote_ssh_args(&params);
        assert!(args.contains(&"-p".to_string()));
        assert!(args.contains(&"2222".to_string()));

        let default_port_params = RemoteSpawnParams { bastion_port: Some(22), ..params };
        assert!(!build_remote_ssh_args(&default_port_params).contains(&"-p".to_string()));
    }

    #[test]
    fn parses_remote_pid_from_echo_output() {
        assert_eq!(parse_remote_pid("12345\n"), Some(12345));
        assert_eq!(parse_remote_pid("Warning: adding host to known_hosts\n67890\n"), Some(67890));
        assert_eq!(parse_remote_pid("kubectl: command not found\n"), None);
    }
}
