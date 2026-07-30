export type ParsedEnv = {
  localPort?: number;
  postgresDatabase?: string;
  postgresPoolSize?: number;
  postgresUser?: string;
  postgresPassword?: string;
};

export type ParsedElasticsearchEnv = {
  localPort?: number;
  esUsername?: string;
  esPassword?: string;
};

export type ParsedMongoEnv = {
  localPort?: number;
  mongoUsername?: string;
  mongoPassword?: string;
  mongoDatabase?: string;
};

export type ParsedClickHouseEnv = {
  localPort?: number;
  clickhouseUser?: string;
  clickhousePassword?: string;
};

const DSN_RE = /^postgres(?:ql)?:\/\/([^:@/]+):([^@]*)@([^:/]+):(\d+)\/([^?]+)/;
const MONGO_URL_RE = /^mongodb:\/\/([^:@/]+):([^@]*)@[^:/]+:(\d+)\//;

function parsePostgresUrl(url: string): ParsedEnv {
  const match = url.match(DSN_RE);
  if (!match) return {};
  const [, user, password, , port, database] = match;
  return {
    postgresUser: user,
    postgresPassword: password,
    localPort: Number(port),
    postgresDatabase: decodeURIComponent(database),
  };
}

function parseEnvLines(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/** Parses a pasted app .env block (POSTGRES_URL/PORT/DATABASE/POOL_SIZE) into form fields.
 * Does NOT and cannot provide the remote (RDS) host/port — that's bastion-side info the
 * app-facing .env never contains, so it must still be entered manually. */
export function parseEnvPaste(text: string): ParsedEnv {
  const result = parseEnvLines(text);
  const fromUrl = result.POSTGRES_URL ? parsePostgresUrl(result.POSTGRES_URL) : {};

  return {
    localPort: result.POSTGRES_PORT ? Number(result.POSTGRES_PORT) : fromUrl.localPort,
    postgresDatabase: result.POSTGRES_DATABASE || fromUrl.postgresDatabase,
    postgresPoolSize: result.POSTGRES_POOL_SIZE ? Number(result.POSTGRES_POOL_SIZE) : undefined,
    postgresUser: fromUrl.postgresUser,
    postgresPassword: fromUrl.postgresPassword,
  };
}

/** Parses a pasted ELASTICSEARCH_HOST/PORT/USERNAME/PASSWORD block into form fields.
 * ELASTICSEARCH_HOST is always the local tunnel side (localhost) and is ignored — the
 * remote (bastion-reachable) Elasticsearch host/port still needs to be entered manually. */
export function parseElasticsearchEnvPaste(text: string): ParsedElasticsearchEnv {
  const result = parseEnvLines(text);
  return {
    localPort: result.ELASTICSEARCH_PORT ? Number(result.ELASTICSEARCH_PORT) : undefined,
    esUsername: result.ELASTICSEARCH_USERNAME || undefined,
    esPassword: result.ELASTICSEARCH_PASSWORD || undefined,
  };
}

/** Parses a pasted MONGO_URL/MONGO_DB block into form fields. MONGO_DB isn't part of the
 * MONGO_URL path (the URL uses directConnection=true with no db segment), so it's parsed
 * separately. The remote (bastion-reachable) Mongo host/port still needs to be entered manually. */
export function parseMongoEnvPaste(text: string): ParsedMongoEnv {
  const result = parseEnvLines(text);
  const match = result.MONGO_URL?.match(MONGO_URL_RE);
  return {
    localPort: match ? Number(match[3]) : undefined,
    mongoUsername: match ? match[1] : undefined,
    mongoPassword: match ? match[2] : undefined,
    mongoDatabase: result.MONGO_DB || undefined,
  };
}

/** Parses a pasted CLICKHOUSE_CLUSTER_HOST/IP/PORT/USER/PASSWORD block into form fields.
 * CLICKHOUSE_CLUSTER_HOST/CLICKHOUSE_IP are always the local tunnel side (localhost) and
 * are ignored, same rationale as ELASTICSEARCH_HOST. */
export function parseClickHouseEnvPaste(text: string): ParsedClickHouseEnv {
  const result = parseEnvLines(text);
  return {
    localPort: result.CLICKHOUSE_PORT ? Number(result.CLICKHOUSE_PORT) : undefined,
    clickhouseUser: result.CLICKHOUSE_USER || undefined,
    clickhousePassword: result.CLICKHOUSE_PASSWORD || undefined,
  };
}
