export type AppSettings = {
  sshUsername: string;
};

export type Environment = {
  id: string;
  name: string;
  color: string;
  bastionHost: string;
  bastionPort?: number;
};

export type SshConfig = {
  identityFile?: string;
};

export type PostgresCreds = {
  type: "postgres";
  /** RDS/DB host reachable from the bastion — used only to build the ssh -L target. */
  remoteDbHost: string;
  remoteDbPort: number;
  postgresDatabase: string;
  postgresPoolSize: number;
  postgresUser: string;
};

export type ElasticsearchCreds = {
  type: "elasticsearch";
  /** Elasticsearch host reachable from the bastion — used only to build the ssh -L target. */
  remoteEsHost: string;
  remoteEsPort: number;
  esUsername: string;
};

export type MongoCreds = {
  type: "mongodb";
  /** MongoDB instance host/IP reachable from the bastion — used only to build the ssh -L target. */
  remoteMongoHost: string;
  remoteMongoPort: number;
  mongoDatabase: string;
  mongoUsername: string;
};

export type ClickHouseConnectionMode = "direct" | "bastion";

export type ClickHouseBastionConfig = {
  /** PEM/identity file for the interactive bastion login used to run kubectl — separate from `SshConfig.identityFile`. */
  pemFile: string;
  bastionSshUser: string;
  k8sService: string;
  k8sServicePort: number;
};

export type ClickHouseCreds = {
  type: "clickhouse";
  mode: ClickHouseConnectionMode;
  /** ClickHouse instance host/IP reachable from the bastion — used only to build the ssh -L target. Direct mode only. */
  remoteChHost?: string;
  /** The tunnel's target port — the instance's own port in Direct mode, or the bastion-local kubectl port-forward port in Bastion mode. */
  remoteChPort: number;
  clickhouseUser: string;
  bastion?: ClickHouseBastionConfig;
};

export type ConnectionCreds = PostgresCreds | ElasticsearchCreds | MongoCreds | ClickHouseCreds;

export type ConnectionRole = "READER" | "WRITER";

export type TunnelStatus =
  | { kind: "disconnected" }
  | { kind: "connecting" }
  | { kind: "connected"; localPort: number }
  | { kind: "error"; message: string };

export type Connection = {
  id: string;
  name: string;
  environmentId: string;
  ssh: SshConfig;
  localPort: number;
  creds: ConnectionCreds;
  role: ConnectionRole;
  status: TunnelStatus;
};

export type ConnectionInput = {
  name: string;
  environmentId: string;
  ssh: SshConfig;
  localPort: number;
  creds: ConnectionCreds;
  role: ConnectionRole;
  secret?: string;
};

export type EnvironmentInput = {
  name: string;
  color: string;
  bastionHost: string;
  bastionPort?: number;
};

/** Non-secret connection details — enough to render the credentials popover without a Keychain read. */
export type CredentialsDto =
  | { type: "postgres"; postgresUser: string; postgresDatabase: string; postgresPoolSize: number; localPort: number }
  | { type: "elasticsearch"; esUsername: string; localPort: number }
  | { type: "mongodb"; mongoUsername: string; mongoDatabase: string; localPort: number }
  | { type: "clickhouse"; clickhouseUser: string; localPort: number };

export const ENV_COLORS = [
  { name: "green", value: "#22c55e" },
  { name: "amber", value: "#f59e0b" },
  { name: "coral", value: "#f43f5e" },
  { name: "blue", value: "#3b82f6" },
  { name: "violet", value: "#8b5cf6" },
];
