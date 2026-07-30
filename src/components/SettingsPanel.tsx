import { useEffect, useState } from "react";
import { api } from "../lib/invoke";

export function SettingsPanel({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [sshUsername, setSshUsername] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getSettings().then((s) => setSshUsername(s.sshUsername));
  }, []);

  const submit = async () => {
    if (!sshUsername.trim()) return;
    setSaving(true);
    try {
      await api.updateSettings(sshUsername.trim());
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col p-5">
      <h2 className="mb-4 text-sm font-semibold text-neutral-900 dark:text-neutral-100">Settings</h2>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-neutral-500">SSH username</span>
        <input
          autoFocus
          value={sshUsername}
          onChange={(e) => setSshUsername(e.target.value)}
          className="rounded border border-neutral-200 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          placeholder="jdoe"
        />
        <span className="text-xs text-neutral-400">
          Used for every SSH tunnel, across all environments and connections.
        </span>
      </label>
      <div className="mt-4 flex justify-end gap-2">
        {onCancel && (
          <button
            onClick={onCancel}
            className="rounded px-3 py-1.5 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
        )}
        <button
          onClick={submit}
          disabled={saving}
          className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
