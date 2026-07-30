import { useEffect, useState } from "react";
import { api } from "../lib/invoke";
import { parseEnvPaste, parseElasticsearchEnvPaste, parseMongoEnvPaste, parseClickHouseEnvPaste } from "../lib/envParser";
import type { Connection, ConnectionCreds, ConnectionRole, Environment, ClickHouseConnectionMode } from "../types";

const K8S_NAME_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

type Props = {
  environments: Environment[];
  connection: Connection | null; // null = create mode
  defaultEnvironmentId: string | null;
  onDone: () => void;
  onCancel: () => void;
};

const DEFAULT_REMOTE_PORT: Record<ConnectionCreds["type"], number> = {
  postgres: 5432,
  elasticsearch: 9200,
  mongodb: 27017,
  clickhouse: 8125,
};

// Local port suggestion seed — usually the same as the remote default, but Mongo's
// local default (27016) intentionally differs from its remote default (27017), and
// ClickHouse's local default (30008) differs from its bastion-local port (8125).
const DEFAULT_LOCAL_PORT_SEED: Record<ConnectionCreds["type"], number> = {
  postgres: DEFAULT_REMOTE_PORT.postgres,
  elasticsearch: DEFAULT_REMOTE_PORT.elasticsearch,
  mongodb: 27016,
  clickhouse: 30008,
};

const DEFAULT_CH_SERVICE_PORT = 8123;

export function ConnectionForm({ environments, connection, defaultEnvironmentId, onDone, onCancel }: Props) {
  const isEdit = Boolean(connection);

  const [type, setType] = useState<ConnectionCreds["type"]>(connection?.creds.type ?? "postgres");
  const [name, setName] = useState(connection?.name ?? "");
  const [environmentId, setEnvironmentId] = useState(
    connection?.environmentId ?? defaultEnvironmentId ?? environments[0]?.id ?? "",
  );
  const [identityFile, setIdentityFile] = useState(connection?.ssh.identityFile ?? "");
  const [role, setRole] = useState<ConnectionRole>(connection?.role ?? "READER");

  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");

  // Postgres fields
  const pgCreds = connection?.creds.type === "postgres" ? connection.creds : null;
  const [remoteDbHost, setRemoteDbHost] = useState(pgCreds?.remoteDbHost ?? "");
  const [remoteDbPort, setRemoteDbPort] = useState(String(pgCreds?.remoteDbPort ?? DEFAULT_REMOTE_PORT.postgres));
  const [postgresDatabase, setPostgresDatabase] = useState(pgCreds?.postgresDatabase ?? "");
  const [postgresPoolSize, setPostgresPoolSize] = useState(String(pgCreds?.postgresPoolSize ?? "10"));
  const [postgresUser, setPostgresUser] = useState(pgCreds?.postgresUser ?? "");

  // Elasticsearch fields
  const esCreds = connection?.creds.type === "elasticsearch" ? connection.creds : null;
  const [remoteEsHost, setRemoteEsHost] = useState(esCreds?.remoteEsHost ?? "");
  const [remoteEsPort, setRemoteEsPort] = useState(String(esCreds?.remoteEsPort ?? DEFAULT_REMOTE_PORT.elasticsearch));
  const [esUsername, setEsUsername] = useState(esCreds?.esUsername ?? "");

  // Mongo fields
  const mongoCreds = connection?.creds.type === "mongodb" ? connection.creds : null;
  const [remoteMongoHost, setRemoteMongoHost] = useState(mongoCreds?.remoteMongoHost ?? "");
  const [remoteMongoPort, setRemoteMongoPort] = useState(
    String(mongoCreds?.remoteMongoPort ?? DEFAULT_REMOTE_PORT.mongodb),
  );
  const [mongoDatabase, setMongoDatabase] = useState(mongoCreds?.mongoDatabase ?? "");
  const [mongoUsername, setMongoUsername] = useState(mongoCreds?.mongoUsername ?? "");

  // ClickHouse fields
  const chCreds = connection?.creds.type === "clickhouse" ? connection.creds : null;
  const [chMode, setChMode] = useState<ClickHouseConnectionMode>(chCreds?.mode ?? "direct");
  const [remoteChHost, setRemoteChHost] = useState(chCreds?.remoteChHost ?? "");
  const [remoteChPort, setRemoteChPort] = useState(String(chCreds?.remoteChPort ?? DEFAULT_REMOTE_PORT.clickhouse));
  const [clickhouseUser, setClickhouseUser] = useState(chCreds?.clickhouseUser ?? "");
  const [pemFile, setPemFile] = useState(chCreds?.bastion?.pemFile ?? "");
  const [bastionSshUser, setBastionSshUser] = useState(chCreds?.bastion?.bastionSshUser ?? "ubuntu");
  const [k8sService, setK8sService] = useState(chCreds?.bastion?.k8sService ?? "rmn-clickhouse");
  const [k8sServicePort, setK8sServicePort] = useState(
    String(chCreds?.bastion?.k8sServicePort ?? DEFAULT_CH_SERVICE_PORT),
  );

  // Shared secret (password / API key) — one per connection, meaning depends on type.
  const [secret, setSecret] = useState("");
  const [changeSecret, setChangeSecret] = useState(!isEdit);

  const [localPort, setLocalPort] = useState(String(connection?.localPort ?? ""));
  const [portAvailable, setPortAvailable] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"basics" | "details">(isEdit ? "details" : "basics");

  const selectedEnv = environments.find((e) => e.id === environmentId);

  useEffect(() => {
    if (!isEdit && !localPort) {
      api.suggestFreePort(DEFAULT_LOCAL_PORT_SEED[type]).then((p) => setLocalPort(String(p)));
    }
  }, [isEdit, localPort, type]);

  useEffect(() => {
    const port = Number(localPort);
    if (!port) {
      setPortAvailable(null);
      return;
    }
    const handle = setTimeout(() => {
      api.checkPort(port).then(setPortAvailable);
    }, 300);
    return () => clearTimeout(handle);
  }, [localPort]);

  const applyPaste = () => {
    if (type === "postgres") {
      const parsed = parseEnvPaste(pasteText);
      if (parsed.localPort) setLocalPort(String(parsed.localPort));
      if (parsed.postgresDatabase) setPostgresDatabase(parsed.postgresDatabase);
      if (parsed.postgresPoolSize) setPostgresPoolSize(String(parsed.postgresPoolSize));
      if (parsed.postgresUser) setPostgresUser(parsed.postgresUser);
      if (parsed.postgresPassword) {
        setSecret(parsed.postgresPassword);
        setChangeSecret(true);
      }
    } else if (type === "elasticsearch") {
      const parsed = parseElasticsearchEnvPaste(pasteText);
      if (parsed.localPort) setLocalPort(String(parsed.localPort));
      if (parsed.esUsername) setEsUsername(parsed.esUsername);
      if (parsed.esPassword) {
        setSecret(parsed.esPassword);
        setChangeSecret(true);
      }
    } else if (type === "mongodb") {
      const parsed = parseMongoEnvPaste(pasteText);
      if (parsed.localPort) setLocalPort(String(parsed.localPort));
      if (parsed.mongoDatabase) setMongoDatabase(parsed.mongoDatabase);
      if (parsed.mongoUsername) setMongoUsername(parsed.mongoUsername);
      if (parsed.mongoPassword) {
        setSecret(parsed.mongoPassword);
        setChangeSecret(true);
      }
    } else {
      const parsed = parseClickHouseEnvPaste(pasteText);
      if (parsed.localPort) setLocalPort(String(parsed.localPort));
      if (parsed.clickhouseUser) setClickhouseUser(parsed.clickhouseUser);
      if (parsed.clickhousePassword) {
        setSecret(parsed.clickhousePassword);
        setChangeSecret(true);
      }
    }
    setPasteMode(false);
  };

  const browseIdentityFile = async () => {
    const path = await api.pickIdentityFile();
    if (path) setIdentityFile(path);
  };

  const validateBasics = () => {
    setError(null);
    if (!type || !environmentId || !name.trim() || !role) {
      setError("Type, environment, name, and role are all required.");
      return false;
    }
    return true;
  };

  const submit = async () => {
    setError(null);

    if (type === "postgres") {
      if (!name.trim() || !environmentId || !remoteDbHost.trim() || !postgresDatabase.trim() || !postgresUser.trim() || !localPort) {
        setError("Name, environment, remote DB host, database, user, and local port are required.");
        return;
      }
    } else if (type === "elasticsearch") {
      if (!name.trim() || !environmentId || !remoteEsHost.trim() || !esUsername.trim() || !localPort) {
        setError("Name, environment, remote Elasticsearch host, username, and local port are required.");
        return;
      }
    } else if (type === "mongodb") {
      if (!name.trim() || !environmentId || !remoteMongoHost.trim() || !mongoDatabase.trim() || !mongoUsername.trim() || !localPort) {
        setError("Name, environment, remote Mongo host, database, username, and local port are required.");
        return;
      }
    } else {
      if (!name.trim() || !environmentId || !remoteChPort || !clickhouseUser.trim() || !localPort) {
        setError("Name, environment, port, ClickHouse user, and local port are required.");
        return;
      }
      if (chMode === "direct") {
        if (!remoteChHost.trim()) {
          setError("ClickHouse instance host/IP is required for Direct mode.");
          return;
        }
      }
      if (chMode === "bastion") {
        if (!pemFile.trim() || !k8sService.trim() || !k8sServicePort) {
          setError("PEM file, k8s service name, and k8s service port are required for Bastion mode.");
          return;
        }
        if (!K8S_NAME_RE.test(k8sService.trim())) {
          setError("K8s service name must be lowercase alphanumeric with hyphens (e.g. rmn-clickhouse).");
          return;
        }
      }
    }

    setSaving(true);
    try {
      const creds: ConnectionCreds =
        type === "postgres"
          ? {
              type: "postgres",
              remoteDbHost: remoteDbHost.trim(),
              remoteDbPort: Number(remoteDbPort) || DEFAULT_REMOTE_PORT.postgres,
              postgresDatabase: postgresDatabase.trim(),
              postgresPoolSize: Number(postgresPoolSize) || 10,
              postgresUser: postgresUser.trim(),
            }
          : type === "elasticsearch"
            ? {
                type: "elasticsearch",
                remoteEsHost: remoteEsHost.trim(),
                remoteEsPort: Number(remoteEsPort) || DEFAULT_REMOTE_PORT.elasticsearch,
                esUsername: esUsername.trim(),
              }
            : type === "mongodb"
              ? {
                  type: "mongodb",
                  remoteMongoHost: remoteMongoHost.trim(),
                  remoteMongoPort: Number(remoteMongoPort) || DEFAULT_REMOTE_PORT.mongodb,
                  mongoDatabase: mongoDatabase.trim(),
                  mongoUsername: mongoUsername.trim(),
                }
              : {
                  type: "clickhouse",
                  mode: chMode,
                  remoteChHost: chMode === "direct" ? remoteChHost.trim() : undefined,
                  remoteChPort: Number(remoteChPort) || DEFAULT_REMOTE_PORT.clickhouse,
                  clickhouseUser: clickhouseUser.trim(),
                  bastion:
                    chMode === "bastion"
                      ? {
                          pemFile: pemFile.trim(),
                          bastionSshUser: bastionSshUser.trim() || "ubuntu",
                          k8sService: k8sService.trim() || "rmn-clickhouse",
                          k8sServicePort: Number(k8sServicePort) || DEFAULT_CH_SERVICE_PORT,
                        }
                      : undefined,
                };

      const input = {
        name: name.trim(),
        environmentId,
        ssh: { identityFile: identityFile.trim() || undefined },
        localPort: Number(localPort),
        creds,
        role,
        secret: changeSecret && secret ? secret : undefined,
      };
      if (isEdit && connection) {
        await api.updateConnection(connection.id, input);
      } else {
        await api.createConnection(input);
      }
      onDone();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const typeLabel = (t: ConnectionCreds["type"]) =>
    t === "postgres" ? "Postgres" : t === "elasticsearch" ? "Elasticsearch" : t === "mongodb" ? "MongoDB" : "ClickHouse";

  return (
    <div className="flex flex-col p-5">
      <h2 className="mb-4 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {isEdit ? "Edit connection" : "Add connection"}
      </h2>

      <div className="flex flex-col gap-4 text-sm">
        {step === "basics" && (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Type</span>
              <select
                value={type}
                onChange={(e) => {
                  setType(e.target.value as ConnectionCreds["type"]);
                  setLocalPort("");
                }}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              >
                <option value="postgres">Postgres</option>
                <option value="elasticsearch">Elasticsearch</option>
                <option value="mongodb">MongoDB</option>
                <option value="clickhouse">ClickHouse</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Environment</span>
              <select
                value={environmentId}
                onChange={(e) => setEnvironmentId(e.target.value)}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              >
                {environments.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                placeholder={
                  type === "postgres"
                    ? "prod-postgres"
                    : type === "elasticsearch"
                      ? "prod-elasticsearch"
                      : type === "mongodb"
                        ? "prod-mongo"
                        : "prod-clickhouse"
                }
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Role</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as ConnectionRole)}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              >
                <option value="READER">Reader</option>
                <option value="WRITER">Writer</option>
              </select>
            </label>
          </>
        )}

        {step === "details" && (
        <>
        {isEdit && (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Environment</span>
              <select
                value={environmentId}
                onChange={(e) => setEnvironmentId(e.target.value)}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              >
                {environments.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500">Role</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as ConnectionRole)}
                className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              >
                <option value="READER">Reader</option>
                <option value="WRITER">Writer</option>
              </select>
            </label>
          </div>
        )}

        {!isEdit && (
          <div className="flex items-center justify-between">
            <div className="text-xs text-neutral-500">
              <span className="font-medium text-neutral-700 dark:text-neutral-300">{name || "Untitled"}</span> ·{" "}
              {selectedEnv?.name ?? "—"} · {role === "READER" ? "Reader" : "Writer"} · {typeLabel(type)}
            </div>
            <button
              type="button"
              onClick={() => setStep("basics")}
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              Back
            </button>
          </div>
        )}

        <div className="rounded-md border border-neutral-200 p-3 dark:border-neutral-700">
          <div className="mb-2 text-xs font-medium text-neutral-500">SSH tunnel</div>
          <div className="mb-2 text-xs text-neutral-400">
            Bastion: {selectedEnv ? `${selectedEnv.bastionHost}:${selectedEnv.bastionPort ?? 22}` : "—"} (set on the
            environment)
          </div>
          <div className="mb-3 grid grid-cols-2 gap-3">
            {type === "postgres" ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Remote DB host (reachable from bastion)</span>
                  <input
                    value={remoteDbHost}
                    onChange={(e) => setRemoteDbHost(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    placeholder="my-rds-instance.xxxxx.rds.amazonaws.com"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Remote DB port</span>
                  <input
                    value={remoteDbPort}
                    onChange={(e) => setRemoteDbPort(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </label>
              </>
            ) : type === "elasticsearch" ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Remote Elasticsearch host (reachable from bastion)</span>
                  <input
                    value={remoteEsHost}
                    onChange={(e) => setRemoteEsHost(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    placeholder="es.internal.example.com"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Remote Elasticsearch port</span>
                  <input
                    value={remoteEsPort}
                    onChange={(e) => setRemoteEsPort(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </label>
              </>
            ) : type === "mongodb" ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Remote Mongo host/IP (reachable from bastion)</span>
                  <input
                    value={remoteMongoHost}
                    onChange={(e) => setRemoteMongoHost(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    placeholder="mongo.internal.example.com"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Remote Mongo port</span>
                  <input
                    value={remoteMongoPort}
                    onChange={(e) => setRemoteMongoPort(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">Connection mode</span>
                  <select
                    value={chMode}
                    onChange={(e) => setChMode(e.target.value as ClickHouseConnectionMode)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  >
                    <option value="direct">Direct</option>
                    <option value="bastion">Bastion + kubectl</option>
                  </select>
                </label>
                {chMode === "direct" && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-neutral-500">ClickHouse instance host/IP (reachable from bastion)</span>
                    <input
                      value={remoteChHost}
                      onChange={(e) => setRemoteChHost(e.target.value)}
                      className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                      placeholder="10.0.4.12"
                    />
                  </label>
                )}
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">
                    {chMode === "direct" ? "ClickHouse instance port" : "Bastion port (reachable from bastion as localhost)"}
                  </span>
                  <input
                    value={remoteChPort}
                    onChange={(e) => setRemoteChPort(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </label>
                {chMode === "bastion" && (
                  <div className="col-span-2 mt-1 flex flex-col gap-3 rounded border border-neutral-200 p-2 dark:border-neutral-700">
                    <div className="text-xs text-neutral-400">
                      Before opening the tunnel, the app SSHes into the bastion and starts{" "}
                      <code>kubectl port-forward</code> in the background, then kills it again on disconnect.
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs text-neutral-500">Bastion PEM file</span>
                      <div className="flex gap-2">
                        <input
                          value={pemFile}
                          onChange={(e) => setPemFile(e.target.value)}
                          className="flex-1 rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                          placeholder="~/.ssh/bastion.pem"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const path = await api.pickIdentityFile();
                            if (path) setPemFile(path);
                          }}
                          className="rounded border border-neutral-200 px-2 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          Browse…
                        </button>
                      </div>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs text-neutral-500">Bastion SSH user</span>
                        <input
                          value={bastionSshUser}
                          onChange={(e) => setBastionSshUser(e.target.value)}
                          className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs text-neutral-500">K8s service name</span>
                        <input
                          value={k8sService}
                          onChange={(e) => setK8sService(e.target.value)}
                          className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                          placeholder="rmn-clickhouse"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs text-neutral-500">K8s service port</span>
                        <input
                          value={k8sServicePort}
                          onChange={(e) => setK8sServicePort(e.target.value)}
                          className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-neutral-500">Identity file (optional — blank uses ssh-agent)</span>
            <div className="flex gap-2">
              <input
                value={identityFile}
                onChange={(e) => setIdentityFile(e.target.value)}
                className="flex-1 rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                placeholder="~/.ssh/id_ed25519"
              />
              <button
                type="button"
                onClick={browseIdentityFile}
                className="rounded border border-neutral-200 px-2 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                Browse…
              </button>
            </div>
          </label>
        </div>

        <div className="rounded-md border border-neutral-200 p-3 dark:border-neutral-700">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-500">
              {type === "postgres"
                ? "Postgres credentials"
                : type === "elasticsearch"
                  ? "Elasticsearch credentials"
                  : type === "mongodb"
                    ? "MongoDB credentials"
                    : "ClickHouse credentials"}
            </span>
            <button
              type="button"
              onClick={() => setPasteMode((v) => !v)}
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              {pasteMode ? "Cancel paste" : "Paste .env"}
            </button>
          </div>

          {pasteMode ? (
            <div className="flex flex-col gap-2">
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={6}
                className="w-full rounded border border-neutral-200 p-2 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-800"
                placeholder={
                  type === "postgres"
                    ? "POSTGRES_URL=postgresql://user:pass@0.0.0.0:5452/mydb\nPOSTGRES_PORT=5452\nPOSTGRES_DATABASE=mydb\nPOSTGRES_POOL_SIZE=10"
                    : type === "elasticsearch"
                      ? "ELASTICSEARCH_HOST=localhost\nELASTICSEARCH_PORT=9400\nELASTICSEARCH_USERNAME=elastic\nELASTICSEARCH_PASSWORD=changeme"
                      : type === "mongodb"
                        ? "MONGO_URL=mongodb://user:pass@127.0.0.1:27016/?directConnection=true&serverSelectionTimeoutMS=2000&appName=mongosh+2.2.1\nMONGO_DB=mydb"
                        : "CLICKHOUSE_CLUSTER_HOST=localhost\nCLICKHOUSE_IP=localhost\nCLICKHOUSE_PORT=30008\nCLICKHOUSE_USER=default\nCLICKHOUSE_PASSWORD=changeme"
                }
              />
              <div className="text-xs text-neutral-400">
                {type === "postgres"
                  ? "Pulls local port, database, pool size, user and password out of the pasted block. The remote DB host above still needs to be entered manually — it isn't part of the app's .env."
                  : type === "elasticsearch"
                    ? "Pulls local port, username and password out of the pasted block. ELASTICSEARCH_HOST is always the local tunnel side and is ignored — the remote Elasticsearch host above still needs to be entered manually."
                    : type === "mongodb"
                      ? "Pulls local port, username and password out of MONGO_URL, and the database out of MONGO_DB. The remote Mongo host above still needs to be entered manually — it isn't part of the app's .env."
                      : "Pulls local port, user and password out of the pasted block. CLICKHOUSE_CLUSTER_HOST/CLICKHOUSE_IP are always the local tunnel side and are ignored — the bastion port and mode above still need to be entered manually."}
              </div>
              <button
                type="button"
                onClick={applyPaste}
                className="self-start rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-700"
              >
                Apply
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {type === "postgres" ? (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-neutral-500">POSTGRES_POOL_SIZE</span>
                    <input
                      value={postgresPoolSize}
                      onChange={(e) => setPostgresPoolSize(e.target.value)}
                      className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-neutral-500">POSTGRES_DATABASE</span>
                    <input
                      value={postgresDatabase}
                      onChange={(e) => setPostgresDatabase(e.target.value)}
                      className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-neutral-500">Postgres user</span>
                    <input
                      value={postgresUser}
                      onChange={(e) => setPostgresUser(e.target.value)}
                      className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </label>
                </>
              ) : type === "elasticsearch" ? (
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">ELASTICSEARCH_USERNAME</span>
                  <input
                    value={esUsername}
                    onChange={(e) => setEsUsername(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </label>
              ) : type === "mongodb" ? (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-neutral-500">MONGO_DB</span>
                    <input
                      value={mongoDatabase}
                      onChange={(e) => setMongoDatabase(e.target.value)}
                      className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-neutral-500">MONGO_USERNAME</span>
                    <input
                      value={mongoUsername}
                      onChange={(e) => setMongoUsername(e.target.value)}
                      className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </label>
                </>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-neutral-500">CLICKHOUSE_USER</span>
                  <input
                    value={clickhouseUser}
                    onChange={(e) => setClickhouseUser(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-xs text-neutral-500">
                  {type === "postgres"
                    ? "POSTGRES_PASSWORD"
                    : type === "elasticsearch"
                      ? "ELASTICSEARCH_PASSWORD"
                      : type === "mongodb"
                        ? "MONGO_PASSWORD"
                        : "CLICKHOUSE_PASSWORD"}{" "}
                  {isEdit && !changeSecret ? "(unchanged)" : ""}
                </span>
                {isEdit && !changeSecret ? (
                  <button
                    type="button"
                    onClick={() => setChangeSecret(true)}
                    className="rounded border border-neutral-200 px-2 py-1 text-left text-xs text-neutral-500 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  >
                    ●●●●●●●● — change
                  </button>
                ) : (
                  <input
                    type="password"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
                  />
                )}
              </label>
            </div>
          )}
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-xs text-neutral-500">Local port</span>
          <div className="flex items-center gap-2">
            <input
              value={localPort}
              onChange={(e) => setLocalPort(e.target.value)}
              className="w-28 rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            />
            {portAvailable === true && <span className="text-xs text-emerald-600">available</span>}
            {portAvailable === false && <span className="text-xs text-rose-600">in use</span>}
          </div>
        </label>
        </>
        )}

        {error && <div className="text-xs text-rose-600">{error}</div>}

        <div className="mt-2 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded px-3 py-1.5 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          {step === "basics" ? (
            <button
              onClick={() => {
                if (validateBasics()) setStep("details");
              }}
              className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Add details
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={saving}
              className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
