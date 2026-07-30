import { useState } from "react";
import { api } from "../lib/invoke";
import { ENV_COLORS } from "../types";
import type { Environment } from "../types";

type FormMode = null | "add" | { editId: string };

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function EnvironmentPillBar({
  environments,
  selected,
  onSelect,
  onChanged,
}: {
  environments: Environment[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChanged: () => void;
}) {
  const [formMode, setFormMode] = useState<FormMode>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(ENV_COLORS[0].value);
  const [bastionHost, setBastionHost] = useState("");
  const [bastionPort, setBastionPort] = useState("22");

  const resetForm = () => {
    setName("");
    setColor(ENV_COLORS[0].value);
    setBastionHost("");
    setBastionPort("22");
    setFormMode(null);
  };

  const startAdd = () => {
    setName("");
    setColor(ENV_COLORS[0].value);
    setBastionHost("");
    setBastionPort("22");
    setFormMode("add");
  };

  const startEdit = (env: Environment) => {
    setName(env.name);
    setColor(env.color);
    setBastionHost(env.bastionHost);
    setBastionPort(env.bastionPort ? String(env.bastionPort) : "");
    setFormMode({ editId: env.id });
  };

  const submit = async () => {
    if (!name.trim() || !bastionHost.trim()) return;
    const input = {
      name: name.trim(),
      color,
      bastionHost: bastionHost.trim(),
      bastionPort: bastionPort ? Number(bastionPort) : undefined,
    };
    if (formMode && typeof formMode === "object") {
      await api.updateEnvironment(formMode.editId, input);
    } else {
      await api.createEnvironment(input);
    }
    resetForm();
    onChanged();
  };

  const editing = formMode && typeof formMode === "object" ? formMode.editId : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={() => onSelect(null)}
        className={`rounded-full px-3 py-1 text-xs font-medium ${
          selected === null
            ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
            : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
        }`}
      >
        All
      </button>
      {environments.map((env) => (
        <div key={env.id} className="group flex items-center gap-0.5">
          <button
            onClick={() => onSelect(env.id)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
              selected === env.id
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: env.color }} />
            {env.name}
          </button>
          <button
            onClick={() => startEdit(env)}
            title="Edit environment"
            className="rounded-full p-1 text-neutral-400 opacity-0 hover:bg-neutral-100 hover:text-neutral-700 group-hover:opacity-100 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          >
            <PencilIcon />
          </button>
        </div>
      ))}

      {formMode === null ? (
        <button
          onClick={startAdd}
          className="rounded-full border border-dashed border-neutral-300 px-3 py-1 text-xs font-medium text-neutral-500 hover:border-neutral-400 hover:text-neutral-700 dark:border-neutral-700 dark:text-neutral-400"
        >
          + Add
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-neutral-200 bg-white p-1.5 dark:border-neutral-700 dark:bg-neutral-900">
          <input
            autoFocus
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-20 rounded border border-neutral-200 px-1.5 py-0.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            placeholder="Bastion IP/host"
            value={bastionHost}
            onChange={(e) => setBastionHost(e.target.value)}
            className="w-32 rounded border border-neutral-200 px-1.5 py-0.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            placeholder="Port"
            value={bastionPort}
            onChange={(e) => setBastionPort(e.target.value)}
            className="w-12 rounded border border-neutral-200 px-1.5 py-0.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <div className="flex items-center gap-0.5">
            {ENV_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => setColor(c.value)}
                className="h-4 w-4 rounded-full ring-offset-1"
                style={{ backgroundColor: c.value, outline: color === c.value ? "2px solid currentColor" : "none" }}
              />
            ))}
          </div>
          <button onClick={submit} className="rounded bg-blue-600 px-2 py-0.5 text-xs text-white hover:bg-blue-700">
            {editing ? "Save" : "Add"}
          </button>
          <button
            onClick={resetForm}
            className="rounded px-2 py-0.5 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
