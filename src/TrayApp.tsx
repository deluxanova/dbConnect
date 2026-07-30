import { invoke } from "@tauri-apps/api/core";
import { useConnections } from "./hooks/useConnections";
import { ConnectionGrid } from "./components/ConnectionGrid";

export default function TrayApp() {
  const { connections, refresh } = useConnections();

  const openMainWindow = () => {
    invoke("show_main_window");
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden rounded-xl bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="flex items-center justify-between border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <span className="text-xs font-semibold">db-connect</span>
        <button onClick={openMainWindow} className="text-xs text-blue-600 hover:underline dark:text-blue-400">
          Open full window
        </button>
      </header>
      <main className="flex-1 overflow-y-auto p-2">
        <ConnectionGrid connections={connections} environments={[]} onEdit={() => {}} onChanged={refresh} compact />
      </main>
    </div>
  );
}
