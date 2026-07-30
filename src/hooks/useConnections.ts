import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/invoke";
import type { Connection, TunnelStatus } from "../types";

type StatusChangedPayload = [string, TunnelStatus];

export function useConnections() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const pollRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const list = await api.listConnections();
    setConnections(list);
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));

    const unlistenPromise = listen<StatusChangedPayload>("tunnel-status-changed", (event) => {
      const [id, status] = event.payload;
      setConnections((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    });

    // fallback poll in case an event is ever missed
    pollRef.current = window.setInterval(refresh, 5000);

    return () => {
      unlistenPromise.then((unlisten) => unlisten());
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [refresh]);

  return { connections, loading, refresh };
}
