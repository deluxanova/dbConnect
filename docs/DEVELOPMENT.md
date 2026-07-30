# Development

## Commands

```bash
npm install

npm run dev            # vite frontend dev server only (no Tauri shell)
npm run tauri dev       # full app, dev mode with hot reload
npm run build             # tsc && vite build — typecheck + production frontend build
npm run tauri build         # produces .app bundle under src-tauri/target/release/bundle/macos/
npm run preview               # vite preview of the built frontend

cargo test --manifest-path src-tauri/Cargo.toml   # backend unit tests (config/keychain round-trip)
```

No dedicated lint script is configured (no ESLint/Prettier config at the top level). TypeScript type-checking happens via `tsc` as part of `npm run build`. Standard `cargo build` / `cargo clippy` / `cargo fmt` are available directly against `src-tauri/Cargo.toml` even though they aren't wired into `package.json`.

## First launch

You'll be asked for your **SSH username** — a single global setting used for every tunnel (Settings gear icon in the main window).

## Local state, for debugging

**Config** (environments, connections, ports, non-secret credential fields, global SSH username) — plain YAML, atomic writes:
```
~/Library/Application Support/db-connect/config.yaml
```

**Secrets** (one password per connection) — macOS Keychain, service `db-connect`, account `{connectionId}:{type}_password`:
```bash
security find-generic-password -s db-connect -a {connectionId}:postgres_password -w
security find-generic-password -s db-connect -a {connectionId}:elasticsearch_password -w
security find-generic-password -s db-connect -a {connectionId}:mongo_password -w
security find-generic-password -s db-connect -a {connectionId}:clickhouse_password -w
```
Or inspect/remove via `Keychain Access.app` (search "db-connect").

## Security notes

- Copying a secret auto-clears the clipboard after 30s, but only if the clipboard still holds exactly what was copied.
- The credentials popover only fetches a password from Keychain when the reveal (eye) icon is clicked, and drops it from component state when the popover closes.
- Identity files (`identityFile`, `pemFile`) are referenced by path only; the app never reads or copies key file contents.
