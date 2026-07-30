# Architecture

`db-connect` is a macOS menubar app for managing SSH-tunneled connections to backing services (Postgres, Elasticsearch, MongoDB, ClickHouse), grouped by environment (dev/staging/prod). There is no connection-type registry/plugin system — each type is a hardcoded creds shape (see [CONNECTION_TYPES.md](./CONNECTION_TYPES.md)).

## Tech stack

- **Backend**: Rust via [Tauri 2](https://tauri.app/) — `tauri-plugin-shell`, `tauri-plugin-dialog`, `tauri-plugin-clipboard-manager`, `serde`/`serde_yaml`, `keyring` (macOS Keychain, `apple-native` feature), `tokio`, `nix` (signals), `dirs`.
- **Frontend**: React 19 + TypeScript, Tailwind CSS 4 (`@tailwindcss/vite`), Vite 7, Radix UI (`@radix-ui/react-popover`).

## File map

```
src-tauri/src/
  main.rs           # entrypoint
  lib.rs             # app bootstrap, tray setup, invoke_handler registrations, quit-kills-tunnels
  commands.rs         # Tauri commands invoked from the frontend
  config.rs            # YAML config load/save (atomic writes), ConnectionCreds tagged union
  keychain.rs            # Keychain wrapper (keyring crate)
  tunnel.rs                # ssh spawn/poll/kill, PID resolution for `-f`, remote kubectl port-forward
  state.rs                   # shared AppState (config + live tunnel handles)
  tray.rs                      # menubar tray icon, popover window toggling
  error.rs

src/
  main.tsx / tray-main.tsx     # entry points for the two windows
  App.tsx                       # main window
  TrayApp.tsx                    # compact tray popover window
  types.ts                        # data model (mirrors the Rust structs)
  lib/invoke.ts                    # typed wrappers around Tauri invoke()
  lib/clipboard.ts                  # copy + 30s auto-clear
  lib/envParser.ts                   # "Paste .env" -> credential fields
  hooks/useConnections.ts             # loads connections, listens for status events
  components/
    ConnectionGrid.tsx, ConnectionCard.tsx, ConnectionForm.tsx
    CredentialsPopover.tsx, CardMenu.tsx, EnvironmentPillBar.tsx
    RoleTag.tsx (READER/WRITER), StatusDot.tsx, SettingsPanel.tsx
```

## Key flows

### Tunnel spawn and PID resolution
Every connection's tunnel is spawned as:
```
ssh -f -N -L {localPort}:{remoteDbHost}:{remoteDbPort} {sshUsername}@{bastionHost} [-p {bastionPort}] [-i {identityFile}] \
    -o ExitOnForwardFailure=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o BatchMode=yes
```
`-f` backgrounds `ssh` after authenticating, so the spawned `Child` exits immediately — there's no handle to hold onto. `tunnel.rs` instead polls `lsof -nP -iTCP:{port} -sTCP:LISTEN -t` right after spawn to resolve the real backgrounded PID, then uses that PID for liveness (`kill -0`) and teardown (`SIGTERM`, `SIGKILL` fallback). The backend polls every ~2s and only pushes a status change to the UI when it actually changes.

`bastionHost`/`bastionPort` live on the **Environment** (shared across connections); `remoteDbHost`/`remoteDbPort` and `sshUsername`/`identityFile` are per-connection or global app settings. See [CONNECTION_TYPES.md](./CONNECTION_TYPES.md) for per-type credential field details.

### ClickHouse dual mode
ClickHouse is the only type with two selectable connection modes, since there's no single remote host reachable from the bastion:
- **Direct** — one `-L` tunnel, same as every other type.
- **Bastion + kubectl** — the app first SSHes into the bastion to start a `kubectl port-forward` (using a separate `pemFile`, distinct from the tunnel's `identityFile`), captures its PID, then opens the local tunnel. Disconnect kills the local tunnel first, then best-effort SSHes back in to kill the remote process by PID.

This is the only connection type with a second, remote process to manage (`RemoteProcess`, `spawn_remote_port_forward`, `kill_remote_port_forward` in `tunnel.rs`).

### Secrets
Each connection has exactly one secret (password) in the macOS Keychain via `keyring`, service `db-connect`, account `{connectionId}:{type}_password`. The password field is structurally absent from the Rust creds structs — it can't leak into the config file. See [DEVELOPMENT.md](./DEVELOPMENT.md) for inspection commands.

### Config storage
Non-secret state (environments, connections, ports, global SSH username) lives in plain YAML at `~/Library/Application Support/db-connect/config.yaml`, written atomically (temp file + rename) on every change.

### Two windows
- `main` (900x640) — the full app.
- `tray` (360x480, hidden/decorationless/alwaysOnTop) — compact popover from the menubar icon.

Closing the main window hides it (doesn't quit). Only a true quit kills every tracked tunnel PID — no orphaned `ssh` processes are left behind (see `lib.rs`).

## Further reading
- [CONNECTION_TYPES.md](./CONNECTION_TYPES.md) — per-type credential shapes and how to add a new type.
- [DEVELOPMENT.md](./DEVELOPMENT.md) — build/test/debug commands.
- [../README.md](../README.md) — full human-oriented documentation this file summarizes.
