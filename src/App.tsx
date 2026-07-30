import { useEffect, useState } from "react";
import { api } from "./lib/invoke";
import { useConnections } from "./hooks/useConnections";
import { EnvironmentPillBar } from "./components/EnvironmentPillBar";
import { ConnectionGrid } from "./components/ConnectionGrid";
import { ConnectionForm } from "./components/ConnectionForm";
import { SettingsPanel } from "./components/SettingsPanel";
import type { Connection, Environment } from "./types";

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export default function App() {
  const { connections, loading, refresh } = useConnections();
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [selectedEnv, setSelectedEnv] = useState<string | null>(null);
  const [panel, setPanel] = useState<"none" | "form" | "settings">("none");
  const [editing, setEditing] = useState<Connection | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);

  const loadEnvironments = async () => {
    const list = await api.listEnvironments();
    setEnvironments(list);
  };

  useEffect(() => {
    loadEnvironments();
    api.getSettings().then((s) => {
      if (!s.sshUsername) setNeedsSetup(true);
    });
  }, []);

  const filtered = selectedEnv ? connections.filter((c) => c.environmentId === selectedEnv) : connections;

  if (needsSetup) {
    return (
      <div className="flex h-screen items-center justify-center bg-neutral-50 dark:bg-neutral-950">
        <div className="w-96 rounded-lg border border-neutral-200 bg-white shadow-sm dark:border-neutral-700 dark:bg-neutral-900">
          <SettingsPanel onDone={() => setNeedsSetup(false)} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="flex items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <div className="flex flex-1 items-center gap-3">
          <EnvironmentPillBar
            environments={environments}
            selected={selectedEnv}
            onSelect={setSelectedEnv}
            onChanged={loadEnvironments}
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPanel("settings")}
            className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            title="Settings"
          >
            <GearIcon />
          </button>
          <button
            onClick={() => {
              setEditing(null);
              setPanel("form");
            }}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
          >
            + Add connection
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="py-16 text-center text-sm text-neutral-400">Loading…</div>
        ) : (
          <ConnectionGrid
            connections={filtered}
            environments={environments}
            onEdit={(c) => {
              setEditing(c);
              setPanel("form");
            }}
            onChanged={refresh}
          />
        )}
      </main>

      {panel !== "none" && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/20 p-4"
          onClick={() => setPanel("none")}
        >
          <div
            className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-neutral-900"
            onClick={(e) => e.stopPropagation()}
          >
            {panel === "form" && (
              <ConnectionForm
                environments={environments}
                connection={editing}
                defaultEnvironmentId={selectedEnv}
                onDone={() => {
                  setPanel("none");
                  refresh();
                }}
                onCancel={() => setPanel("none")}
              />
            )}
            {panel === "settings" && (
              <SettingsPanel onDone={() => setPanel("none")} onCancel={() => setPanel("none")} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
