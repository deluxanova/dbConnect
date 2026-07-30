# CLAUDE.md

`db-connect` is a macOS menubar app (Tauri 2 + React/TS) for managing SSH-tunneled connections to backing services (Postgres, Elasticsearch, MongoDB, ClickHouse), grouped by environment. It has no plugin/registry system for connection types — `ConnectionCreds` is a hardcoded tagged union with one variant per type; don't propose a registry/plugin refactor unless asked.

## Where to look

- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — tech stack, file map, tunnel/secrets/ClickHouse dual-mode flows.
- [docs/CONNECTION_TYPES.md](./docs/CONNECTION_TYPES.md) — per-type credential shapes and the checklist for adding a new type.
- [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md) — build/test/debug commands, local config/secrets locations.
- [README.md](./README.md) — full human-oriented documentation the docs/ files summarize.
- [CHANGELOG.md](./CHANGELOG.md) — version history reconstructed from git log.

## Quick commands

```bash
npm run tauri dev                                   # run the app, dev mode
npm run build                                          # tsc && vite build
cargo test --manifest-path src-tauri/Cargo.toml           # backend tests
```

## Conventions to preserve

- Secrets (passwords) are never fields on the Rust creds structs — they live only in the macOS Keychain, keyed by `{connectionId}:{type}_password`. Don't add a secret field to a config struct.
- Non-secret config is plain YAML at `~/Library/Application Support/db-connect/config.yaml`, written atomically. Preserve atomic-write semantics on any change to `config.rs`.
- Adding a new connection type touches exactly 6 files — see [docs/CONNECTION_TYPES.md](./docs/CONNECTION_TYPES.md) for the checklist.
