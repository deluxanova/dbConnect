import * as DropdownMenu from "@radix-ui/react-popover";
import { useState } from "react";
import { api } from "../lib/invoke";
import { copyWithAutoClear } from "../lib/clipboard";
import type { Connection, Environment } from "../types";

export function CardMenu({
  connection,
  environments,
  onEdit,
  onChanged,
}: {
  connection: Connection;
  environments: Environment[];
  onEdit: () => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [showDuplicate, setShowDuplicate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const close = () => {
    setOpen(false);
    setShowDuplicate(false);
    setConfirmDelete(false);
  };

  const handleCopyLaunchCommand = async () => {
    try {
      const cmd = await api.copyLaunchCommand(connection.id);
      await copyWithAutoClear(cmd, false);
    } catch (e) {
      console.error(e);
    }
    close();
  };

  const handleDuplicate = async (targetEnvironmentId: string) => {
    await api.duplicateConnection(connection.id, targetEnvironmentId);
    onChanged();
    close();
  };

  const handleDelete = async () => {
    await api.deleteConnection(connection.id);
    onChanged();
    close();
  };

  return (
    <DropdownMenu.Root open={open} onOpenChange={(v) => (v ? setOpen(v) : close())}>
      <DropdownMenu.Trigger asChild>
        <button
          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          title="More"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
            <circle cx="5" cy="12" r="1.5" />
            <circle cx="12" cy="12" r="1.5" />
            <circle cx="19" cy="12" r="1.5" />
          </svg>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          sideOffset={6}
          align="end"
          className="z-50 w-52 rounded-lg border border-neutral-200 bg-white p-1 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
        >
          {!showDuplicate && !confirmDelete && (
            <div className="flex flex-col">
              <button
                className="rounded px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                onClick={() => {
                  onEdit();
                  close();
                }}
              >
                Edit
              </button>
              <button
                className="rounded px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                onClick={() => setShowDuplicate(true)}
              >
                Duplicate to another environment
              </button>
              <button
                className="rounded px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                onClick={handleCopyLaunchCommand}
              >
                Copy launch command
              </button>
              <button
                className="rounded px-2 py-1.5 text-left text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950"
                onClick={() => setConfirmDelete(true)}
              >
                Delete
              </button>
            </div>
          )}
          {showDuplicate && (
            <div className="flex flex-col">
              <div className="px-2 py-1 text-xs text-neutral-400">Duplicate to…</div>
              {environments
                .filter((e) => e.id !== connection.environmentId)
                .map((e) => (
                  <button
                    key={e.id}
                    className="rounded px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    onClick={() => handleDuplicate(e.id)}
                  >
                    {e.name}
                  </button>
                ))}
              {environments.length <= 1 && (
                <div className="px-2 py-1.5 text-xs text-neutral-400">No other environments yet.</div>
              )}
            </div>
          )}
          {confirmDelete && (
            <div className="flex flex-col gap-1 p-1">
              <div className="px-1 py-1 text-xs text-neutral-500 dark:text-neutral-400">
                Delete "{connection.name}"? This removes its stored password too.
              </div>
              <button
                className="rounded bg-rose-600 px-2 py-1.5 text-left text-white hover:bg-rose-700"
                onClick={handleDelete}
              >
                Delete
              </button>
              <button
                className="rounded px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                onClick={close}
              >
                Cancel
              </button>
            </div>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
