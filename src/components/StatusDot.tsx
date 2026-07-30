import type { TunnelStatus } from "../types";

export function StatusDot({ status }: { status: TunnelStatus }) {
  switch (status.kind) {
    case "disconnected":
      return (
        <span className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          <span className="h-2 w-2 rounded-full bg-neutral-400 dark:bg-neutral-600" />
          Disconnected
        </span>
      );
    case "connecting":
      return (
        <span className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
          Connecting…
        </span>
      );
    case "connected":
      return (
        <span className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Connected
        </span>
      );
    case "error":
      return (
        <span className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400" title={status.message}>
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          Error
        </span>
      );
  }
}
