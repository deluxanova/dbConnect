import { ConnectionCard } from "./ConnectionCard";
import type { Connection, Environment } from "../types";

export function ConnectionGrid({
  connections,
  environments,
  onEdit,
  onChanged,
  compact,
}: {
  connections: Connection[];
  environments: Environment[];
  onEdit: (connection: Connection) => void;
  onChanged: () => void;
  compact?: boolean;
}) {
  if (connections.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center py-16 text-sm text-neutral-400">
        No connections yet.
      </div>
    );
  }
  return (
    <div className={compact ? "flex flex-col gap-2" : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
      {connections.map((c) => (
        <ConnectionCard
          key={c.id}
          connection={c}
          environment={environments.find((e) => e.id === c.environmentId)}
          environments={environments}
          onEdit={() => onEdit(c)}
          onChanged={onChanged}
          compact={compact}
        />
      ))}
    </div>
  );
}
