use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::config::{
    self, AppConfig, ClickHouseConnectionMode, Connection, ConnectionCreds, ConnectionRole, Environment, SshConfig,
};
use crate::error::AppError;
use crate::keychain;
use crate::state::AppState;
use crate::tunnel::{self, RemoteProcess, RemoteSpawnParams, SpawnParams, TunnelHandle, TunnelStatus};

// ---------- DTOs ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionView {
    #[serde(flatten)]
    pub connection: Connection,
    pub status: TunnelStatus,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInput {
    pub name: String,
    pub environment_id: String,
    #[serde(default)]
    pub ssh: SshConfig,
    pub local_port: u16,
    pub creds: ConnectionCreds,
    #[serde(default)]
    pub role: ConnectionRole,
    pub secret: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentInput {
    pub name: String,
    pub color: String,
    pub bastion_host: String,
    pub bastion_port: Option<u16>,
}

/// Non-secret connection details, enough to render the credentials popover without touching Keychain.
#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum CredentialsDto {
    #[serde(rename = "postgres")]
    Postgres {
        postgres_user: String,
        postgres_database: String,
        postgres_pool_size: u32,
        local_port: u16,
    },
    #[serde(rename = "elasticsearch")]
    Elasticsearch { es_username: String, local_port: u16 },
    #[serde(rename = "mongodb")]
    Mongo { mongo_username: String, mongo_database: String, local_port: u16 },
    #[serde(rename = "clickhouse")]
    ClickHouse { clickhouse_user: String, local_port: u16 },
}

/// Returns the tracked status for a connection, or — if nothing is tracked — checks
/// whether a process is actually listening on the connection's local port and, if so,
/// adopts it as a tracked tunnel. This covers tunnels started outside the app (or left
/// over from a previous session) so the UI doesn't wrongly show "Disconnected" for a
/// tunnel that is genuinely working.
fn status_of(tunnels: &mut std::collections::HashMap<String, TunnelHandle>, conn: &Connection) -> TunnelStatus {
    if let Some(h) = tunnels.get(&conn.id) {
        return h.status.clone();
    }
    if let Some(pid) = tunnel::find_ssh_pid_for_port(conn.local_port) {
        let status = TunnelStatus::Connected { local_port: conn.local_port };
        tunnels.insert(
            conn.id.clone(),
            TunnelHandle { pid: Some(pid), local_port: conn.local_port, status: status.clone(), remote: None },
        );
        return status;
    }
    TunnelStatus::Disconnected
}

fn to_view(cfg_conn: &Connection, tunnels: &mut std::collections::HashMap<String, TunnelHandle>) -> ConnectionView {
    ConnectionView {
        status: status_of(tunnels, cfg_conn),
        connection: cfg_conn.clone(),
    }
}

fn env_by_id<'a>(cfg: &'a AppConfig, id: &str) -> Result<&'a Environment, AppError> {
    cfg.environments
        .iter()
        .find(|e| e.id == id)
        .ok_or_else(|| AppError::NotFound(format!("environment {id}")))
}

fn conn_by_id<'a>(cfg: &'a AppConfig, id: &str) -> Result<&'a Connection, AppError> {
    cfg.connections
        .iter()
        .find(|c| c.id == id)
        .ok_or_else(|| AppError::NotFound(format!("connection {id}")))
}

// ---------- settings ----------

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Result<config::AppSettings, String> {
    Ok(state.config.lock().unwrap().settings.clone())
}

#[tauri::command]
pub fn update_settings(state: State<AppState>, ssh_username: String) -> Result<(), String> {
    let mut cfg = state.config.lock().unwrap();
    cfg.settings.ssh_username = ssh_username;
    config::save_config(&cfg).map_err(String::from)
}

// ---------- environments ----------

#[tauri::command]
pub fn list_environments(state: State<AppState>) -> Result<Vec<Environment>, String> {
    Ok(state.config.lock().unwrap().environments.clone())
}

#[tauri::command]
pub fn create_environment(state: State<AppState>, input: EnvironmentInput) -> Result<Environment, String> {
    let mut cfg = state.config.lock().unwrap();
    let env = Environment {
        id: Uuid::new_v4().to_string(),
        name: input.name,
        color: input.color,
        bastion_host: input.bastion_host,
        bastion_port: input.bastion_port,
    };
    cfg.environments.push(env.clone());
    config::save_config(&cfg).map_err(String::from)?;
    Ok(env)
}

#[tauri::command]
pub fn update_environment(
    state: State<AppState>,
    id: String,
    input: EnvironmentInput,
) -> Result<Environment, String> {
    let mut cfg = state.config.lock().unwrap();
    let env = cfg
        .environments
        .iter_mut()
        .find(|e| e.id == id)
        .ok_or_else(|| AppError::NotFound(format!("environment {id}")))?;
    env.name = input.name;
    env.color = input.color;
    env.bastion_host = input.bastion_host;
    env.bastion_port = input.bastion_port;
    let updated = env.clone();
    config::save_config(&cfg).map_err(String::from)?;
    Ok(updated)
}

#[tauri::command]
pub fn delete_environment(state: State<AppState>, id: String) -> Result<(), String> {
    let mut cfg = state.config.lock().unwrap();
    cfg.environments.retain(|e| e.id != id);
    config::save_config(&cfg).map_err(String::from)
}

// ---------- connections ----------

#[tauri::command]
pub fn list_connections(state: State<AppState>) -> Result<Vec<ConnectionView>, String> {
    let cfg = state.config.lock().unwrap();
    let mut tunnels = state.tunnels.lock().unwrap();
    Ok(cfg.connections.iter().map(|c| to_view(c, &mut tunnels)).collect())
}

/// Two connections forwarding to the same local port race each other's ssh process
/// for that port and produce confusing, spurious tunnel errors — refuse it outright.
fn check_local_port_free(cfg: &AppConfig, local_port: u16, excluding_id: Option<&str>) -> Result<(), AppError> {
    let clash = cfg
        .connections
        .iter()
        .find(|c| c.local_port == local_port && excluding_id != Some(c.id.as_str()));
    if let Some(c) = clash {
        return Err(AppError::Config(format!(
            "local port {local_port} is already used by connection \"{}\" — pick a different local port",
            c.name
        )));
    }
    Ok(())
}

#[tauri::command]
pub fn create_connection(state: State<AppState>, input: ConnectionInput) -> Result<Connection, String> {
    let id = Uuid::new_v4().to_string();
    let mut cfg = state.config.lock().unwrap();
    check_local_port_free(&cfg, input.local_port, None).map_err(String::from)?;
    if let Some(secret) = &input.secret {
        if !secret.is_empty() {
            keychain::set_secret(&id, input.creds.password_field(), secret).map_err(String::from)?;
        }
    }
    let conn = Connection {
        id,
        name: input.name,
        environment_id: input.environment_id,
        ssh: input.ssh,
        local_port: input.local_port,
        creds: input.creds,
        role: input.role,
    };
    cfg.connections.push(conn.clone());
    config::save_config(&cfg).map_err(String::from)?;
    Ok(conn)
}

#[tauri::command]
pub fn update_connection(
    state: State<AppState>,
    id: String,
    input: ConnectionInput,
) -> Result<Connection, String> {
    if let Some(secret) = &input.secret {
        if !secret.is_empty() {
            keychain::set_secret(&id, input.creds.password_field(), secret).map_err(String::from)?;
        }
    }
    let mut cfg = state.config.lock().unwrap();
    check_local_port_free(&cfg, input.local_port, Some(&id)).map_err(String::from)?;
    let conn = cfg
        .connections
        .iter_mut()
        .find(|c| c.id == id)
        .ok_or_else(|| AppError::NotFound(format!("connection {id}")))?;
    conn.name = input.name;
    conn.environment_id = input.environment_id;
    conn.ssh = input.ssh;
    conn.local_port = input.local_port;
    conn.creds = input.creds;
    conn.role = input.role;
    let updated = conn.clone();
    config::save_config(&cfg).map_err(String::from)?;
    Ok(updated)
}

#[tauri::command]
pub async fn delete_connection(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let handle = {
        let mut tunnels = state.tunnels.lock().unwrap();
        tunnels.remove(&id)
    };
    if let Some(handle) = handle {
        tunnel::kill_tunnel(&handle).await.map_err(String::from)?;
    }
    let password_field = {
        let cfg = state.config.lock().unwrap();
        conn_by_id(&cfg, &id).map_err(String::from)?.creds.password_field()
    };
    keychain::delete_secret(&id, password_field).map_err(String::from)?;
    let mut cfg = state.config.lock().unwrap();
    cfg.connections.retain(|c| c.id != id);
    config::save_config(&cfg).map_err(String::from)
}

#[tauri::command]
pub fn duplicate_connection(
    state: State<AppState>,
    id: String,
    target_environment_id: String,
) -> Result<Connection, String> {
    let mut cfg = state.config.lock().unwrap();
    let source = conn_by_id(&cfg, &id).map_err(String::from)?.clone();
    let new_id = Uuid::new_v4().to_string();
    let password_field = source.creds.password_field();
    if let Some(password) = keychain::get_secret(&id, password_field).map_err(String::from)? {
        keychain::set_secret(&new_id, password_field, &password).map_err(String::from)?;
    }
    let suggested_port = tunnel::find_next_free_port(source.local_port + 1);
    let dup = Connection {
        id: new_id,
        name: format!("{} (copy)", source.name),
        environment_id: target_environment_id,
        ssh: source.ssh.clone(),
        local_port: suggested_port,
        creds: source.creds.clone(),
        role: source.role,
    };
    cfg.connections.push(dup.clone());
    config::save_config(&cfg).map_err(String::from)?;
    Ok(dup)
}

// ---------- tunnels ----------

/// Records a failed-connect status in the tunnel map (so it isn't clobbered by the
/// next status refresh, which would otherwise default a untracked connection back to
/// Disconnected) and emits it to the frontend.
fn fail_connect(app: &AppHandle, state: &State<'_, AppState>, id: &str, local_port: u16, message: String) -> String {
    let status = TunnelStatus::Error { message };
    state.tunnels.lock().unwrap().insert(
        id.to_string(),
        TunnelHandle { pid: None, local_port, status: status.clone(), remote: None },
    );
    app.emit("tunnel-status-changed", (id, &status)).ok();
    match &status {
        TunnelStatus::Error { message } => message.clone(),
        _ => unreachable!(),
    }
}

/// ClickHouse Bastion-mode config resolved from a connection, owned so it can be used
/// after the config lock is dropped.
struct BastionForwardTarget {
    bastion_ssh_user: String,
    pem_file: String,
    k8s_service: String,
    k8s_service_port: u16,
}

#[tauri::command]
pub async fn connect_tunnel(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let spawn_owned = {
        let cfg = state.config.lock().unwrap();
        let conn = conn_by_id(&cfg, &id).map_err(String::from)?;
        let env = env_by_id(&cfg, &conn.environment_id).map_err(String::from)?;
        let (remote_host, remote_port) = conn.creds.tunnel_target();
        let bastion_forward = match &conn.creds {
            ConnectionCreds::ClickHouse(ch) if ch.mode == ClickHouseConnectionMode::Bastion => {
                let b = ch.bastion.as_ref().ok_or_else(|| {
                    String::from("ClickHouse connection is set to Bastion mode but has no bastion config")
                })?;
                Some(BastionForwardTarget {
                    bastion_ssh_user: b.bastion_ssh_user.clone(),
                    pem_file: b.pem_file.clone(),
                    k8s_service: b.k8s_service.clone(),
                    k8s_service_port: b.k8s_service_port,
                })
            }
            _ => None,
        };
        (
            conn.local_port,
            remote_host.to_string(),
            remote_port,
            cfg.settings.ssh_username.clone(),
            env.bastion_host.clone(),
            env.bastion_port,
            conn.ssh.identity_file.clone(),
            bastion_forward,
        )
    };

    let (local_port, remote_host, remote_port, ssh_username, bastion_host, bastion_port, identity_file, bastion_forward) =
        spawn_owned;

    if ssh_username.is_empty() {
        let message = fail_connect(
            &app,
            &state,
            &id,
            local_port,
            "SSH username is not set — configure it in Settings first".into(),
        );
        return Err(message);
    }

    app.emit("tunnel-status-changed", (&id, &TunnelStatus::Connecting)).ok();

    // ClickHouse Bastion mode: start the remote kubectl port-forward first — the local
    // -L tunnel below is only useful once something is listening on the bastion side.
    let remote_process = if let Some(bastion) = &bastion_forward {
        let remote_params = RemoteSpawnParams {
            bastion_host: &bastion_host,
            bastion_port,
            bastion_ssh_user: &bastion.bastion_ssh_user,
            pem_file: &bastion.pem_file,
            k8s_service: &bastion.k8s_service,
            k8s_service_port: bastion.k8s_service_port,
            ch_port: remote_port,
        };
        match tunnel::spawn_remote_port_forward(remote_params).await {
            Ok(remote_pid) => Some(RemoteProcess {
                remote_pid,
                bastion_host: bastion_host.clone(),
                bastion_port,
                bastion_ssh_user: bastion.bastion_ssh_user.clone(),
                pem_file: bastion.pem_file.clone(),
            }),
            Err(e) => return Err(fail_connect(&app, &state, &id, local_port, e.to_string())),
        }
    } else {
        None
    };

    let params = SpawnParams {
        local_port,
        remote_host: &remote_host,
        remote_port,
        ssh_username: &ssh_username,
        bastion_host: &bastion_host,
        bastion_port,
        identity_file: identity_file.as_deref(),
    };

    match tunnel::spawn_tunnel(params).await {
        Ok(mut handle) => {
            handle.remote = remote_process;
            let status = handle.status.clone();
            state.tunnels.lock().unwrap().insert(id.clone(), handle);
            app.emit("tunnel-status-changed", (&id, &status)).ok();
            spawn_poller(app, id);
            Ok(())
        }
        Err(e) => {
            // Avoid orphaning the just-started remote kubectl process if the local
            // tunnel then fails to bind.
            if let Some(remote) = &remote_process {
                let _ = tunnel::kill_remote_port_forward(remote).await;
            }
            Err(fail_connect(&app, &state, &id, local_port, e.to_string()))
        }
    }
}

fn spawn_poller(app: AppHandle, id: String) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            let state = app.state::<AppState>();
            let pid_and_port = {
                let tunnels = state.tunnels.lock().unwrap();
                tunnels.get(&id).map(|h| (h.pid, h.local_port, h.status.clone()))
            };
            let Some((pid, local_port, prev_status)) = pid_and_port else {
                return; // tunnel removed (disconnected/deleted)
            };
            let new_status = tunnel::poll_tunnel(&tunnel::TunnelHandle {
                pid,
                local_port,
                status: prev_status.clone(),
                remote: None,
            })
            .await;
            if new_status != prev_status {
                if let Some(handle) = state.tunnels.lock().unwrap().get_mut(&id) {
                    handle.status = new_status.clone();
                }
                app.emit("tunnel-status-changed", (&id, &new_status)).ok();
            }
            if matches!(new_status, TunnelStatus::Error { .. }) {
                return; // stop polling a dead tunnel; user must reconnect
            }
        }
    });
}

/// Disconnects a connection's tunnel. This kills both the tracked process (if any)
/// *and* whatever is actually listening on the connection's local port, so a tunnel
/// started outside the app (or left over from an earlier session/crash) can still be
/// killed from the UI rather than silently blocking future connect attempts.
#[tauri::command]
pub async fn disconnect_tunnel(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let handle = state.tunnels.lock().unwrap().remove(&id);
    if let Some(handle) = handle {
        tunnel::kill_tunnel(&handle).await.map_err(String::from)?;
    }
    let local_port = {
        let cfg = state.config.lock().unwrap();
        conn_by_id(&cfg, &id).map_err(String::from)?.local_port
    };
    if let Some(pid) = tunnel::find_ssh_pid_for_port(local_port) {
        tunnel::kill_pid(pid).await.map_err(String::from)?;
    }
    app.emit("tunnel-status-changed", (&id, &TunnelStatus::Disconnected)).ok();
    Ok(())
}

#[tauri::command]
pub fn get_tunnel_status(state: State<AppState>, id: String) -> Result<TunnelStatus, String> {
    let cfg = state.config.lock().unwrap();
    let conn = conn_by_id(&cfg, &id).map_err(String::from)?;
    Ok(status_of(&mut state.tunnels.lock().unwrap(), conn))
}

// ---------- ports ----------

#[tauri::command]
pub fn check_port(port: u16) -> bool {
    tunnel::is_port_available(port)
}

#[tauri::command]
pub fn suggest_free_port(start: u16) -> u16 {
    tunnel::find_next_free_port(start)
}

// ---------- credentials ----------

#[tauri::command]
pub fn get_credentials(state: State<AppState>, id: String) -> Result<CredentialsDto, String> {
    let cfg = state.config.lock().unwrap();
    let conn = conn_by_id(&cfg, &id).map_err(String::from)?;
    Ok(match &conn.creds {
        ConnectionCreds::Postgres(c) => CredentialsDto::Postgres {
            postgres_user: c.postgres_user.clone(),
            postgres_database: c.postgres_database.clone(),
            postgres_pool_size: c.postgres_pool_size,
            local_port: conn.local_port,
        },
        ConnectionCreds::Elasticsearch(c) => CredentialsDto::Elasticsearch {
            es_username: c.es_username.clone(),
            local_port: conn.local_port,
        },
        ConnectionCreds::Mongo(c) => CredentialsDto::Mongo {
            mongo_username: c.mongo_username.clone(),
            mongo_database: c.mongo_database.clone(),
            local_port: conn.local_port,
        },
        ConnectionCreds::ClickHouse(c) => CredentialsDto::ClickHouse {
            clickhouse_user: c.clickhouse_user.clone(),
            local_port: conn.local_port,
        },
    })
}

/// Fetched only when the user reveals or copies the password — never bundled into get_credentials.
#[tauri::command]
pub fn get_password(state: State<AppState>, id: String) -> Result<Option<String>, String> {
    let cfg = state.config.lock().unwrap();
    let conn = conn_by_id(&cfg, &id).map_err(String::from)?;
    keychain::get_secret(&id, conn.creds.password_field()).map_err(String::from)
}

#[tauri::command]
pub fn set_credential_secret(id: String, field: String, value: String) -> Result<(), String> {
    keychain::set_secret(&id, &field, &value).map_err(String::from)
}

// ---------- misc ----------

#[tauri::command]
pub fn copy_launch_command(state: State<AppState>, id: String) -> Result<String, String> {
    let cfg = state.config.lock().unwrap();
    let conn = conn_by_id(&cfg, &id).map_err(String::from)?;
    let env = env_by_id(&cfg, &conn.environment_id).map_err(String::from)?;
    if cfg.settings.ssh_username.is_empty() {
        return Err("SSH username is not set — configure it in Settings first".into());
    }
    let (remote_host, remote_port) = conn.creds.tunnel_target();
    let params = SpawnParams {
        local_port: conn.local_port,
        remote_host,
        remote_port,
        ssh_username: &cfg.settings.ssh_username,
        bastion_host: &env.bastion_host,
        bastion_port: env.bastion_port,
        identity_file: conn.ssh.identity_file.as_deref(),
    };
    Ok(tunnel::launch_command_string(&params))
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    crate::tray::show_main_window(&app);
}

#[tauri::command]
pub async fn pick_identity_file(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().blocking_pick_file().map(|f| f.to_string())
    })
    .await
    .map_err(|e| e.to_string())
}
