// The dashboard's shared state: GET /api/state every 2 s. Polling pauses while a write is in flight, so a form never
// redraws from a half-saved state; every write refreshes once it ends.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AppState } from "@contract";
import { API, get, onWriteEnd, writes } from "./client.ts";
import { useRoute } from "../app/router.ts";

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
  // E25: /dashboard/runs?run=<id> shows that video's own workflow; anything else, the latest run.
  const route = useRoute();
  const run = route.page === "runs" ? (route.params.get("run") ?? "") : "";
  const shown = useRef(run);
  if (shown.current !== run) {
    // Another video: forget the last one at once, so its data never shows under this one's name.
    shown.current = run;
    last.current = "";
  }

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/state${run ? `?date=${encodeURIComponent(run)}` : ""}`, { cache: "no-store" });
      const text = await r.text();
      setOffline(!r.ok);
      if (!r.ok || text === last.current || shown.current !== run) return; // an answer for a video no longer shown
      last.current = text;
      setState(JSON.parse(text) as AppState);
    } catch {
      setOffline(true);
    }
  }, [run]);

  useEffect(() => {
    if (run) setState((s) => (s?.run?.date === run ? s : null)); // a skeleton until this video's state arrives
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
