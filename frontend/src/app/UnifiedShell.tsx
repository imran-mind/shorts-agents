// E45 (issue #155): the new app's shell: one menu for everything. Sidebar (icon rail on tablets), 5 tabs on phones.
// Used only while sections.unifiedApp is on; the classic Shell.tsx is untouched.
import { wordsFor } from "../lib/i18n/index.ts";
import { Fragment, useEffect, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { useAppState } from "../api/AppState.tsx";
import { get, writes } from "../api/client.ts";
import { Button } from "../ui/Button.tsx";
import { NoInternet, SignedOut, useOnline } from "../ui/states.tsx";
import { UndoProvider } from "../ui/undo.tsx";
import { postsBadge, UNIFIED_NAV, UNIFIED_TABS, type UnifiedId } from "../lib/unified.ts";
import { useAuth } from "./Auth.tsx";
import { VideoNotices } from "./VideoNotices.tsx";
import { navigate, TITLE, type PageId } from "./router.ts";
import "../ui/unified.css";

const ICONS: Record<UnifiedId, ReactNode> = {
  create: <path d="M12 5v14M5 12h14" />,
  posts: <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h4" />,
  calendar: <path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4" />,
  results: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  accounts: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>),
  settings: (<><circle cx="12" cy="12" r="3.5" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3" /></>),
};

export function UnifiedShell({ page, children }: { page: PageId; children: ReactNode }) {
  const { offline } = useAppState();
  const { me, logout, expired, keepOnExpiry, signedBackIn } = useAuth();
  const online = useOnline();
  useEffect(() => keepOnExpiry(), [keepOnExpiry]);
  // The state poll only says "not answering"; asking again through get() is what notices an ended session (401).
  useEffect(() => {
    if (offline) get("/api/state").catch(() => undefined);
  }, [offline]);
  const saving = useSyncExternalStore(writes.subscribe, writes.count);
  // Pressing Create always starts a clean Create screen, even from Create itself.
  const [fresh, setFresh] = useState(0);
  // #228: how many posts failed, looked at again on every page and after a post changes.
  const [failedPosts, setFailedPosts] = useState(0);
  // #247: the menu in the app language; read again after it is saved.
  const [words, setWords] = useState(wordsFor("en"));
  useEffect(() => {
    const read = () => void get<{ settings: { appLanguage: string } }>("/api/app/settings").then((v) => setWords(wordsFor(v.settings.appLanguage)), () => undefined);
    read();
    addEventListener("settings-changed", read);
    return () => removeEventListener("settings-changed", read);
  }, []);
  useEffect(() => {
    const count = () => void get<{ items: { status: string }[] }>("/api/app/posts").then((r) => setFailedPosts(r.items.filter((p) => p.status === "failed").length), () => undefined);
    count();
    addEventListener("posts-changed", count);
    return () => removeEventListener("posts-changed", count);
  }, [page]);
  const badge = postsBadge(0, failedPosts);

  useEffect(() => {
    document.title = `${TITLE[page]} · Let's Go Social`;
    scrollTo(0, 0);
  }, [page]);

  // Navigate first, then remount, so the clean screen never sees the old address.
  const startClean = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate("/dashboard/create");
    setFresh((n) => n + 1);
  };

  const link = (id: UnifiedId, current: boolean, attr: "data-page" | "data-tab") => (
    <a key={id} href={`/dashboard/${id}`} {...{ [attr]: id }} aria-current={current ? "page" : undefined} onClick={id === "create" ? startClean : undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg>
      <span>{words[id]}</span>
      {id === "posts" && badge && (
        <i className={`ubadge ${badge.tone}`} title={badge.label} aria-label={badge.label}>
          {badge.count}
        </i>
      )}
    </a>
  );

  return (
    <div className="app uapp">
      <aside className="sidebar" aria-label="Sections">
        <div className="brand">
          <i aria-hidden="true">▶</i>
          <span>Let's Go Social</span>
        </div>
        <nav className="nav" id="sidenav">
          {UNIFIED_NAV.map((id) => link(id, page === id, "data-page"))}
        </nav>
        {me.email && (
          <div className="who" id="who">
            <span title={me.email}>{me.email}</span>
            <Button id="b-logout" aria-label="Log out" title="Log out" action={logout}>Log out</Button>
          </div>
        )}
      </aside>
      <main className="main">
        <div className="progress" id="progress" role="progressbar" aria-label="Saving" hidden={saving === 0}>
          <i />
        </div>
        <header className="appbar" id="appbar">
          <i className="appmark" aria-hidden="true">▶</i>
          <b id="appbar-title">{TITLE[page]}</b>
        </header>
        {!online && <NoInternet />}
        {online && offline && !expired && (
          <p className="band err" role="alert">The app can't reach the server. Check your internet and try again.</p>
        )}
        <VideoNotices />
        <UndoProvider>
          <Fragment key={page === "create" ? fresh : page}>{children}</Fragment>
        </UndoProvider>
        {expired && <SignedOut email={me.email} onBack={signedBackIn} />}
      </main>
      <nav className="tabbar" id="tabbar" aria-label="Sections">
        {UNIFIED_TABS.map((id) => link(id, page === id || (id === "settings" && page === "accounts"), "data-tab"))}
      </nav>
    </div>
  );
}
