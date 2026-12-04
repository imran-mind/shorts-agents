// The dashboard's shared state: GET /api/state every 2 s. Polling pauses while a write is in flight, so a form never
// redraws from a half-saved state; every write refreshes once it ends.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AppState } from "@contract";
import { API, get, onWriteEnd, writes } from "./client.ts";

interface Ctx {
  state: AppState | null;
  /** True after a failed refresh (the backend isn't answering). */
  offline: boolean;
  refresh(): Promise<void>;
}

const StateContext = createContext<Ctx>({ state: null, offline: false, refresh: async () => {} });

export function AppStateProvider({ children, everyMs = 2000 }: { children: ReactNode; everyMs?: number }) {
  const [state, setState] = useState<AppState | null>(null);
  const [offline, setOffline] = useState(false);
  const last = useRef("");

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/state`, { cache: "no-store" });
      const text = await r.text();
      setOffline(!r.ok);
      if (!r.ok || text === last.current) return;
      last.current = text;
      setState(JSON.parse(text) as AppState);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    onWriteEnd(() => void refresh());
    const t = setInterval(() => {
      if (writes.count() === 0) void refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [refresh, everyMs]);

  return <StateContext.Provider value={{ state, offline, refresh }}>{children}</StateContext.Provider>;
}

export const useAppState = () => useContext(StateContext);

/** Polls a GET route while the component is shown (pages with their own data, like Video drafts). */
export function usePolled<T>(path: string | null, everyMs: number): { data: T | null; reload(): Promise<void> } {
  const [data, setData] = useState<T | null>(null);
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await get<T>(path));
    } catch {
      /* keep the last data; the shell shows when the backend is offline */
    }
  }, [path]);
  useEffect(() => {
    void reload();
    const t = setInterval(() => {
      if (writes.count() === 0) void reload();
    }, everyMs);
    return () => clearInterval(t);
  }, [reload, everyMs]);
  return { data, reload };
}
