import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { api } from "../lib/invoke";
import { copyWithAutoClear } from "../lib/clipboard";
import type { Connection, CredentialsDto } from "../types";

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function buildUrl(creds: CredentialsDto & { type: "postgres" }, password: string) {
  return `postgresql://${creds.postgresUser}:${password}@0.0.0.0:${creds.localPort}/${creds.postgresDatabase}`;
}

function buildMongoUrl(creds: CredentialsDto & { type: "mongodb" }, password: string) {
  return `mongodb://${creds.mongoUsername}:${password}@127.0.0.1:${creds.localPort}/?directConnection=true&serverSelectionTimeoutMS=2000&appName=mongosh+2.2.1`;
}

function PlainRow({ label, value, onCopy }: { label: string; value: string; onCopy: (value: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 font-mono text-xs">
      <span className="truncate text-neutral-500 dark:text-neutral-400">
        {label}=<span className="text-neutral-800 dark:text-neutral-200">{value}</span>
      </span>
      <button
        className="shrink-0 rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
        onClick={() => onCopy(value)}
        title="Copy"
      >
        <CopyIcon />
      </button>
    </div>
  );
}

/** A row whose value embeds (or *is*) a secret — only revealed/copied on demand, fetching
 * (or reusing) the real secret from Keychain regardless of reveal state. */
function SecretRow({
  label,
  masked,
  reveal,
  password,
  onFetchPassword,
}: {
  label: string;
  masked: string;
  reveal: (password: string) => string;
  password: string | null;
  onFetchPassword: () => Promise<string>;
}) {
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);

  const display = revealed && password !== null ? reveal(password) : masked;

  const toggleReveal = async () => {
    if (!revealed && password === null) {
      setBusy(true);
      await onFetchPassword();
      setBusy(false);
    }
    setRevealed((r) => !r);
  };

  const copy = async () => {
    setBusy(true);
    const pwd = password ?? (await onFetchPassword());
    setBusy(false);
    await copyWithAutoClear(reveal(pwd), true);
  };

  return (
    <div className="flex items-center justify-between gap-2 font-mono text-xs">
      <span className="truncate text-neutral-500 dark:text-neutral-400">
        {label}=<span className="text-neutral-800 dark:text-neutral-200">{display}</span>
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          onClick={toggleReveal}
          disabled={busy}
          title={revealed ? "Hide" : "Reveal"}
        >
          <EyeIcon />
        </button>
        <button
          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          onClick={copy}
          disabled={busy}
          title="Copy"
        >
          <CopyIcon />
        </button>
      </div>
    </div>
  );
}

export function CredentialsPopover({ connection }: { connection: Connection }) {
  const [open, setOpen] = useState(false);
  const [creds, setCreds] = useState<CredentialsDto | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  const handleOpenChange = async (next: boolean) => {
    setOpen(next);
    if (next) {
      const dto = await api.getCredentials(connection.id);
      setCreds(dto);
    } else {
      setCreds(null);
      setPassword(null);
    }
  };

  const fetchPassword = async (): Promise<string> => {
    const pwd = (await api.getPassword(connection.id)) ?? "";
    setPassword(pwd);
    return pwd;
  };

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <button
          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          title="View credentials"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2}>
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="end"
          className="z-50 w-96 rounded-lg border border-neutral-200 bg-white p-3 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
        >
          {!creds ? (
            <div className="py-4 text-center text-xs text-neutral-400">Loading…</div>
          ) : (
            <div className="space-y-2">
              {creds.type === "postgres" ? (
                <>
                  <SecretRow
                    label="POSTGRES_URL"
                    masked={buildUrl(creds, "••••••••")}
                    reveal={(pwd) => buildUrl(creds, pwd)}
                    password={password}
                    onFetchPassword={fetchPassword}
                  />
                  <PlainRow
                    label="POSTGRES_PORT"
                    value={String(creds.localPort)}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                  <PlainRow
                    label="POSTGRES_DATABASE"
                    value={creds.postgresDatabase}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                  <PlainRow
                    label="POSTGRES_POOL_SIZE"
                    value={String(creds.postgresPoolSize)}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                </>
              ) : creds.type === "elasticsearch" ? (
                <>
                  <PlainRow label="ELASTICSEARCH_HOST" value="localhost" onCopy={(v) => copyWithAutoClear(v, false)} />
                  <PlainRow
                    label="ELASTICSEARCH_PORT"
                    value={String(creds.localPort)}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                  <PlainRow
                    label="ELASTICSEARCH_USERNAME"
                    value={creds.esUsername}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                  <SecretRow
                    label="ELASTICSEARCH_PASSWORD"
                    masked="••••••••"
                    reveal={(pwd) => pwd}
                    password={password}
                    onFetchPassword={fetchPassword}
                  />
                </>
              ) : creds.type === "mongodb" ? (
                <>
                  <SecretRow
                    label="MONGO_URL"
                    masked={buildMongoUrl(creds, "••••••••")}
                    reveal={(pwd) => buildMongoUrl(creds, pwd)}
                    password={password}
                    onFetchPassword={fetchPassword}
                  />
                  <PlainRow label="MONGO_DB" value={creds.mongoDatabase} onCopy={(v) => copyWithAutoClear(v, false)} />
                </>
              ) : (
                <>
                  <PlainRow label="CLICKHOUSE_CLUSTER_HOST" value="localhost" onCopy={(v) => copyWithAutoClear(v, false)} />
                  <PlainRow label="CLICKHOUSE_IP" value="localhost" onCopy={(v) => copyWithAutoClear(v, false)} />
                  <PlainRow
                    label="CLICKHOUSE_PORT"
                    value={String(creds.localPort)}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                  <PlainRow
                    label="CLICKHOUSE_USER"
                    value={creds.clickhouseUser}
                    onCopy={(v) => copyWithAutoClear(v, false)}
                  />
                  <SecretRow
                    label="CLICKHOUSE_PASSWORD"
                    masked="••••••••"
                    reveal={(pwd) => pwd}
                    password={password}
                    onFetchPassword={fetchPassword}
                  />
                </>
              )}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
