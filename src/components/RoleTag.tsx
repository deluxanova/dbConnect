import type { ConnectionRole } from "../types";

export function RoleTag({ role }: { role: ConnectionRole }) {
  const isWriter = role === "WRITER";
  return (
    <span
      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
        isWriter
          ? "bg-orange-50 text-orange-600 dark:bg-orange-950 dark:text-orange-400"
          : "bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400"
      }`}
    >
      {role}
    </span>
  );
}
