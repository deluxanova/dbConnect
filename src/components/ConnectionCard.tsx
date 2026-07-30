import { useState } from "react";
import { api } from "../lib/invoke";
import { StatusDot } from "./StatusDot";
import { RoleTag } from "./RoleTag";
import { CredentialsPopover } from "./CredentialsPopover";
import { CardMenu } from "./CardMenu";
import type { Connection, Environment } from "../types";
import postgresLogo from "../assets/postgres.png";

function ElasticsearchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="#f04e98" strokeWidth={2}>
      <path d="M4 8h16M4 12h10M4 16h13" strokeLinecap="round" />
    </svg>
  );
}

function MongoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="#47a248" strokeWidth={2}>
      <path d="M12 2c3 3.5 5 7.5 5 11a5 5 0 0 1-10 0c0-3.5 2-7.5 5-11Z" strokeLinejoin="round" />
      <path d="M12 15v6" strokeLinecap="round" />
    </svg>
  );
}

function ClickHouseIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="#FFCC01" strokeWidth={2}>
      <rect x="3" y="4" width="2.5" height="16" fill="#FFCC01" stroke="none" />
      <rect x="7.5" y="4" width="2.5" height="16" fill="#FFCC01" stroke="none" />
      <rect x="12" y="4" width="2.5" height="16" fill="#FFCC01" stroke="none" />
      <rect x="16.5" y="4" width="4.5" height="16" fill="#FFCC01" stroke="none" />
    </svg>
  );
}

export function ConnectionCard({
  connection,
  environment,
  environments,
  onEdit,
  onChanged,
  compact,
}: {
  connection: Connection;
  environment: Environment | undefined;
  environments: Environment[];
  onEdit: () => void;
  onChanged: () => void;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const isConnected = connection.status.kind === "connected";
  const isConnecting = connection.status.kind === "connecting" || busy;

  const toggle = async () => {
    setBusy(true);
    try {
      if (isConnected || connection.status.kind === "error") {
        if (isConnected) {
          await api.disconnectTunnel(connection.id);
        } else {
          await api.connectTunnel(connection.id);
        }
      } else {
        await api.connectTunnel(connection.id);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-lg border-l-4 border border-neutral-200 bg-white p-3 shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
      style={{ borderLeftColor: environment?.color ?? "#a3a3a3" }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 dark:bg-blue-950">
            {connection.creds.type === "postgres" ? (
              <img src={postgresLogo} alt="PostgreSQL" className="h-5 w-5 object-contain" />
            ) : connection.creds.type === "elasticsearch" ? (
              <ElasticsearchIcon />
            ) : connection.creds.type === "mongodb" ? (
              <MongoIcon />
            ) : (
              <ClickHouseIcon />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <div className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                {connection.name}
              </div>
              <RoleTag role={connection.role} />
            </div>
            {!compact && environment && (
              <div className="truncate text-xs text-neutral-400">{environment.bastionHost}</div>
            )}
          </div>
        </div>
        {!compact && (
          <div className="flex shrink-0 items-center gap-0.5">
            <CredentialsPopover connection={connection} />
            <CardMenu connection={connection} environments={environments} onEdit={onEdit} onChanged={onChanged} />
          </div>
        )}
      </div>

      <div
        className="flex items-center justify-between"
        title={
          connection.status.kind === "error"
            ? connection.status.message
            : connection.creds.type === "clickhouse" && connection.creds.mode === "bastion"
              ? "via bastion + kubectl"
              : undefined
        }
      >
        <StatusDot status={connection.status} />
        <button
          onClick={toggle}
          disabled={isConnecting}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 ${
            isConnected
              ? "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              : "bg-blue-600 text-white hover:bg-blue-700"
          }`}
        >
          {isConnecting ? "…" : isConnected ? "Disconnect" : "Connect"}
        </button>
      </div>
    </div>
  );
}
