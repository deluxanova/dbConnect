import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  Connection,
  ConnectionInput,
  CredentialsDto,
  Environment,
  EnvironmentInput,
  TunnelStatus,
} from "../types";

export const api = {
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (sshUsername: string) => invoke<void>("update_settings", { sshUsername }),

  listEnvironments: () => invoke<Environment[]>("list_environments"),
  createEnvironment: (input: EnvironmentInput) => invoke<Environment>("create_environment", { input }),
  updateEnvironment: (id: string, input: EnvironmentInput) =>
    invoke<Environment>("update_environment", { id, input }),
  deleteEnvironment: (id: string) => invoke<void>("delete_environment", { id }),

  listConnections: () => invoke<Connection[]>("list_connections"),
  createConnection: (input: ConnectionInput) => invoke<Connection>("create_connection", { input }),
  updateConnection: (id: string, input: ConnectionInput) =>
    invoke<Connection>("update_connection", { id, input }),
  deleteConnection: (id: string) => invoke<void>("delete_connection", { id }),
  duplicateConnection: (id: string, targetEnvironmentId: string) =>
    invoke<Connection>("duplicate_connection", { id, targetEnvironmentId }),

  connectTunnel: (id: string) => invoke<void>("connect_tunnel", { id }),
  disconnectTunnel: (id: string) => invoke<void>("disconnect_tunnel", { id }),
  getTunnelStatus: (id: string) => invoke<TunnelStatus>("get_tunnel_status", { id }),

  checkPort: (port: number) => invoke<boolean>("check_port", { port }),
  suggestFreePort: (start: number) => invoke<number>("suggest_free_port", { start }),

  getCredentials: (id: string) => invoke<CredentialsDto>("get_credentials", { id }),
  getPassword: (id: string) => invoke<string | null>("get_password", { id }),
  setCredentialSecret: (id: string, field: string, value: string) =>
    invoke<void>("set_credential_secret", { id, field, value }),

  copyLaunchCommand: (id: string) => invoke<string>("copy_launch_command", { id }),
  pickIdentityFile: () => invoke<string | null>("pick_identity_file"),
};
