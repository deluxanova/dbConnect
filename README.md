# db-connect

A macOS menubar app that makes it easy to SSH-tunnel into your backing services (Postgres, Elasticsearch, MongoDB, ClickHouse) across environments (dev/staging/prod) — without ever storing secrets on disk. Connections are grouped by environment, and each connection's password lives only in the macOS Keychain, never in a config file on your machine.

There's no connection-type registry/plugin system — each type is a hardcoded creds shape (see "Adding a new connection type later" below).

## Prerequisites

- macOS (uses the Keychain and `lsof`/`kill` process management directly)
- [Node.js](https://nodejs.org/) 18+
- [Rust](https://www.rust-lang.org/tools/install) (via `rustup`) — needed to build the Tauri backend
- Xcode Command Line Tools: `xcode-select --install`

## Running

```bash
npm install
npm run tauri dev     # dev, with hot reload
npm run tauri build   # produces an .app bundle under src-tauri/target/release/bundle/macos/
cargo test --manifest-path src-tauri/Cargo.toml   # backend unit tests (config/keychain round-trip)
```

On first launch you'll be asked for your **SSH username** — this is a single global setting used for every tunnel, since it's the same person connecting everywhere.

## How tunnels are spawned

Each connection's tunnel is:

```
ssh -f -N -L {localPort}:{remoteDbHost}:{remoteDbPort} {sshUsername}@{bastionHost} [-p {bastionPort}] [-i {identityFile}] \
    -o ExitOnForwardFailure=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o BatchMode=yes
```

- **`bastionHost`/`bastionPort`** live on the **Environment** (shared by every connection in that environment), not per-connection.
- **`remoteDbHost`/`remoteDbPort`** (Postgres) or **`remoteEsHost`/`remoteEsPort`** (Elasticsearch) are per-connection — the actual hostname reachable *from the bastion*. This is entirely separate from the app-facing values shown in the credentials popover, which point at the *local* tunneled side (see below) — the two are easy to conflate but serve different purposes.
- **`sshUsername`** is the one global app setting (Settings gear icon in the main window).
- **`identityFile`** is per-connection and optional — leave it blank to rely on `ssh-agent`.
- `-p` is only included when the bastion port isn't 22.

### Elasticsearch credentials

The credentials popover for an Elasticsearch connection shows 4 flat keys (no combined URL, unlike Postgres):

```
ELASTICSEARCH_HOST=localhost
ELASTICSEARCH_PORT={localPort}
ELASTICSEARCH_USERNAME={esUsername}
ELASTICSEARCH_PASSWORD={password}
```

`ELASTICSEARCH_HOST` is always `localhost` — the local side of the tunnel. The remote Elasticsearch port defaults to `9200`; the local port is auto-suggested starting from `9200` and is otherwise unrelated to the remote port. Only the password is masked by default; revealing/copying it fetches it from Keychain on demand, same as Postgres.

### ClickHouse: Direct vs. Bastion+kubectl modes

ClickHouse is the only connection type with two selectable connection modes, since — unlike the other types — there's no single remote host reachable from the bastion; the tunnel always targets `localhost` on the bastion, but *what's listening there* depends on the environment:

- **Direct** — identical to every other type: one `ssh -L {localPort}:localhost:{chPort} {sshUsername}@{bastionHost} ...` tunnel. Use this when something (e.g. a persistent kubectl port-forward someone else runs) is already listening on the bastion at `localhost:{chPort}`.
- **Bastion + kubectl** — the app also runs a second, non-interactive SSH command *before* the tunnel above, to start the listener itself:
  ```
  ssh -i {pemFile} {bastionSshUser}@{bastionHost} "nohup kubectl port-forward service/{k8sService} {chPort}:{k8sServicePort} </dev/null >/tmp/connmanager-kubectl-{chPort}.log 2>&1 & echo $!"
  ```
  The printed PID is captured and stored alongside the tunnel's local PID. On disconnect, the app kills the local tunnel first, then SSHes back in to kill the remote `kubectl port-forward` by PID — best-effort, so a slow/unreachable bastion never blocks the local disconnect from completing. Before starting a new remote port-forward, the app also runs a scoped `pkill -f 'kubectl port-forward service/{k8sService} {chPort}:'` to reap anything left over from a crashed prior session.

  The bastion login here uses a **separate PEM/identity file** (`pemFile`) from the per-connection `identityFile` used for the `-L` tunnel itself — the two can differ (e.g. different keys, or the tunnel relying on `ssh-agent` while the bastion login needs an explicit key).

Default ports: local `30008`, bastion-local `chPort` `8125`, k8s service port `8123`.

### ClickHouse credentials

The credentials popover shows 5 flat keys:

```
CLICKHOUSE_CLUSTER_HOST=localhost
CLICKHOUSE_IP=localhost
CLICKHOUSE_PORT={localPort}
CLICKHOUSE_USER={clickhouseUser}
CLICKHOUSE_PASSWORD={password}
```

`CLICKHOUSE_CLUSTER_HOST`/`CLICKHOUSE_IP` are always `localhost` — the local side of the tunnel, regardless of mode — same convention as `ELASTICSEARCH_HOST` above.

### POSTGRES_URL vs. the remote DB host

The credentials popover shows exactly 4 keys, matching how they'd go in a real app `.env`:

```
POSTGRES_URL=postgresql://{postgresUser}:{password}@0.0.0.0:{localPort}/{postgresDatabase}
POSTGRES_PORT={localPort}
POSTGRES_DATABASE={postgresDatabase}
POSTGRES_POOL_SIZE={postgresPoolSize}
```

`POSTGRES_URL` is a full connection string built client-side from `postgresUser` + the Keychain password + the local port + the database name — it always points at `0.0.0.0:{localPort}`, i.e. the local side of the tunnel, because that's what an app running on your machine actually connects to. It has nothing to do with `remoteDbHost` (that only ever appears in the `-L` target of the ssh command itself, never in the popover). Only the password segment inside the URL is masked by default; revealing or copying it fetches the real password from Keychain on demand via a separate `get_password` command (kept apart from the non-secret `get_credentials` call so opening the popover never touches Keychain).

`-f` makes `ssh` fork to the background after authenticating, so the process Rust spawns exits immediately on success — there's no `Child` handle to hold onto for the life of the tunnel. Instead, `src-tauri/src/tunnel.rs` resolves the real backgrounded PID by polling `lsof -nP -iTCP:{port} -sTCP:LISTEN -t` right after a successful spawn, and uses that PID for all later liveness checks (`kill -0`) and for `disconnect`/quit (`SIGTERM`, `SIGKILL` fallback). The backend polls every ~2s and only reports a status change to the UI when it actually changes (not every tick).

App quit kills every tracked tunnel PID first — no orphaned `ssh` processes.

## Where secrets are stored

Each connection has exactly one secret (password), stored in the **macOS Keychain** via the `keyring` crate:
- Service: `db-connect`
- Account: `{connectionId}:postgres_password` (Postgres), `{connectionId}:elasticsearch_password` (Elasticsearch), `{connectionId}:mongo_password` (MongoDB), or `{connectionId}:clickhouse_password` (ClickHouse)

The secret never has a field to serialize into on the `Connection`/`PostgresCreds`/`ElasticsearchCreds`/`MongoCreds`/`ClickHouseCreds` Rust structs — it's structurally impossible for it to leak into the config file. You can inspect/remove it directly via `Keychain Access.app` (search "db-connect") or:

```bash
security find-generic-password -s db-connect -a {connectionId}:postgres_password -w
security find-generic-password -s db-connect -a {connectionId}:elasticsearch_password -w
security find-generic-password -s db-connect -a {connectionId}:clickhouse_password -w
```

Everything else (environments, connections, SSH host/port, local port, non-secret credential fields, the global SSH username) lives in plain YAML at:

```
~/Library/Application Support/db-connect/config.yaml
```

written atomically (temp file + rename) on every change.

## Security notes

- Copying a secret (single field or "Copy all as .env") clears the clipboard automatically after 30 seconds, but only if the clipboard still holds exactly what was copied — so it never clobbers something else you copied in the meantime.
- The credentials popover only fetches the password from Keychain when you click the reveal (eye) icon — not just from opening the popover — and it's dropped from component state when the popover closes.
- Identity files are referenced by path only; the app never reads or copies key file contents.

## Adding a new connection type later

There's deliberately no registry/plugin abstraction — `Connection.creds` is a hardcoded tagged union (`ConnectionCreds` in Rust, `ConnectionCreds` in TS) with one variant per type. Elasticsearch and MongoDB were both added by following these seams; a new type shaped like them follows the same pattern:

1. `src-tauri/src/config.rs` — add a new `*Creds` struct and a variant on `ConnectionCreds`, plus `tunnel_target()`/`password_field()` arms.
2. `src-tauri/src/commands.rs` — extend `CredentialsDto` and the `get_credentials` match arm.
3. `src/types.ts` — add the new creds type to the `ConnectionCreds`/`CredentialsDto` unions.
4. `src/components/ConnectionForm.tsx` — add a case to the type selector and a conditional field section.
5. `src/components/CredentialsPopover.tsx` — add a branch for the new type's popover rows.
6. `src/components/ConnectionCard.tsx` — add an icon for the new type.

**ClickHouse is a special case**, worth calling out if you're using it as a reference: it's the only type with a second, remote (bastion-side) process to manage (the optional `kubectl port-forward` in Bastion mode), so it also needed `RemoteProcess`/`spawn_remote_port_forward`/`kill_remote_port_forward` in `tunnel.rs` and mode-branching in `connect_tunnel`/`kill_tunnel` in `commands.rs`. A future type only needs the 6-step checklist above unless it also needs a two-hop connection like this.

## Project layout

```
src-tauri/src/
  config.rs      # YAML config load/save (atomic writes)
  keychain.rs     # Keychain wrapper (keyring crate)
  tunnel.rs        # ssh spawn/poll/kill, PID resolution for -f, port checks
  commands.rs       # Tauri commands invoked from the frontend
  tray.rs            # menubar tray icon, popover window toggling
  state.rs            # shared AppState (config + live tunnel handles)

src/
  types.ts                  # data model (mirrors the Rust structs)
  lib/invoke.ts               # typed wrappers around Tauri invoke()
  lib/clipboard.ts             # copy + 30s auto-clear
  lib/envParser.ts              # "Paste .env" -> credential fields
  hooks/useConnections.ts        # loads connections, listens for status events
  components/                     # cards, environment pills, credentials popover, form, settings
  App.tsx                          # main window
  TrayApp.tsx                       # compact tray popover window
```
