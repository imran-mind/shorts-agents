// E58: one settings form. What is typed and not saved yet is kept while you change tabs (and warned about on reload).
import { useEffect, useState } from "react";
import type { AppSettings, AppSettingsView } from "@contract";
import { get, post } from "../../../api/client.ts";

const drafts = new Map<string, object>();
if (typeof addEventListener === "function") addEventListener("beforeunload", (e) => drafts.size && e.preventDefault());
export const dropDrafts = () => drafts.clear();

export function useSettings<T extends object>(tab: string, read: (s: AppSettings) => T) {
  const [view, setView] = useState<AppSettingsView | null>(null);
  const [draft, setDraft] = useState<T | null>((drafts.get(tab) as T) ?? null);
  const [said, setSaid] = useState("");
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void get<AppSettingsView>("/api/app/settings").then(setView, () => setFailed(true));
  };
  useEffect(load, []);
  const value = draft ?? (view ? read(view.settings) : null);
  return {
    view,
    failed,
    load,
    value,
    said,
    changed: draft !== null,
    edit(change: Partial<T>) {
      const next = { ...value!, ...change };
      drafts.set(tab, next);
      setDraft(next);
      setSaid("");
    },
    undo() {
      drafts.delete(tab);
      setDraft(null);
    },
    async save(body: object) {
      try {
        setView(await post<AppSettingsView>("/api/app/settings", body));
        drafts.delete(tab);
        setDraft(null);
        setSaid("Saved.");
      } catch (e) {
        setSaid(e instanceof Error ? e.message : String(e));
      }
    },
  };
}
