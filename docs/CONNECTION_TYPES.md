# Connection Types

`Connection.creds` is a hardcoded tagged union (`ConnectionCreds` in both Rust `src-tauri/src/config.rs` and TS `src/types.ts`) — one variant per backing service. There is deliberately no plugin/registry abstraction.

## Credential fields (as shown in the credentials popover)

| Type | Fields | Notes |
|---|---|---|
| **Postgres** | `POSTGRES_URL`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_POOL_SIZE` | `POSTGRES_URL` is built client-side (`postgresUser` + Keychain password + local port + database) and always points at `0.0.0.0:{localPort}` — the local side of the tunnel. |
| **Elasticsearch** | `ELASTICSEARCH_HOST`, `ELASTICSEARCH_PORT`, `ELASTICSEARCH_USERNAME`, `ELASTICSEARCH_PASSWORD` | 4 flat keys, no combined URL. Host is always `localhost`. Remote port defaults to `9200`. |
| **MongoDB** | see `MongoCreds` in `config.rs` / `types.ts` | Added in commit `97a687c`. |
| **ClickHouse** | `CLICKHOUSE_CLUSTER_HOST`, `CLICKHOUSE_IP`, `CLICKHOUSE_PORT`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | Host/IP always `localhost`. Only type with two connection modes (see below). Default ports: local `30008`, bastion-local `chPort` `8125`, k8s service port `8123`. |

Only the password segment of each is masked by default; revealing/copying it fetches the real value from Keychain on demand (kept separate from the non-secret `get_credentials` call so opening the popover never touches Keychain).

## ClickHouse: Direct vs. Bastion+kubectl

ClickHouse is the only type with a second, remote (bastion-side) process to manage:
- **Direct** — one `-L` tunnel like every other type; use when something else (e.g. a persistent kubectl port-forward someone else runs) already listens on the bastion.
- **Bastion + kubectl** — the app SSHes into the bastion first (using a separate `pemFile`, distinct from the per-connection `identityFile`) to start `kubectl port-forward service/{k8sService} {chPort}:{k8sServicePort}` as a background process, captures its PID, then opens the local tunnel targeting `localhost:{chPort}` on the bastion. Disconnect kills the local tunnel first, then best-effort SSHes back in to kill the remote process. Before starting a new remote port-forward the app also runs a scoped `pkill` to reap leftovers from a crashed prior session.

This needed extra plumbing beyond the standard checklist below: `RemoteProcess`, `spawn_remote_port_forward`, `kill_remote_port_forward` in `tunnel.rs`, and mode-branching in `connect_tunnel`/`kill_tunnel` in `commands.rs`.

## Adding a new connection type

Follow these 6 steps (this is how Elasticsearch and MongoDB were added):

1. `src-tauri/src/config.rs` — add a new `*Creds` struct and a variant on `ConnectionCreds`, plus `tunnel_target()`/`password_field()` arms.
2. `src-tauri/src/commands.rs` — extend `CredentialsDto` and the `get_credentials` match arm.
3. `src/types.ts` — add the new creds type to the `ConnectionCreds`/`CredentialsDto` unions.
4. `src/components/ConnectionForm.tsx` — add a case to the type selector and a conditional field section.
5. `src/components/CredentialsPopover.tsx` — add a branch for the new type's popover rows.
6. `src/components/ConnectionCard.tsx` — add an icon for the new type.

A new type only needs a second remote process (like ClickHouse) if it can't be reached by a single `-L` tunnel from the bastion — most types won't need this.
