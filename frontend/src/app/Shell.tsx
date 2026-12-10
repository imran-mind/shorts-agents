// The app shell: sidebar (collapsible to an icon rail), breadcrumb, top progress bar, and the current page.
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useAppState } from "../api/AppState.tsx";
import { post, writes } from "../api/client.ts";
import { ordinal } from "../lib/format.ts";
import { quotaBanner, quotaFull } from "../lib/quota.ts";
import { Button } from "../ui/Button.tsx";
import { useAuth } from "./Auth.tsx";
import { TITLE, type PageId, type Route } from "./router.ts";

const ICONS: Record<Exclude<PageId, "setup">, ReactNode> = {
  admin: (<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .8 3.2 2.6 3.5 5.5" /></>),
  profile: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>),
  create: (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" /></>),
  runs: (<><circle cx="5" cy="6" r="2.5" /><circle cx="19" cy="6" r="2.5" /><circle cx="12" cy="18" r="2.5" /><path d="M7.5 6h9M6.5 8l4 8M17.5 8l-4 8" /></>),
  drafts: (<><rect x="5" y="2.5" width="14" height="19" rx="3" /><path d="M10.5 9.5v5l4-2.5z" /></>),
  analytics: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  comments: <path d="M4 5h16v11H9l-5 4z" />,
};
const NAV = ["profile", "create", "runs", "drafts", "analytics", "comments"] as const;

// ---- Breadcrumb tail per page (e.g. the chosen day) ----
const CrumbContext = createContext<(page: PageId, text: string) => void>(() => {});
/** Adds text after the page name in the breadcrumb while the page is shown. */
export function useCrumb(page: PageId, text: string) {
  const set = useContext(CrumbContext);
  useEffect(() => set(page, text), [set, page, text]);
}

/**
 * E24: the daily video quota is used up. A warning, not an error; Dismiss hides it for this browser session, except on
 * Create, where it always shows. English, then Hindi.
 */
function QuotaBanner({ limit, onCreate }: { limit: number; onCreate: boolean }) {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem("quotaBannerHidden") === "1");
  if (hidden && !onCreate) return null;
  const t = quotaBanner(limit);
  return (
    <div className="band quota" id="quota-banner" role="status">
      <div className="qbox">
        <p>
          <span aria-hidden="true">⚠️ </span>
          {t.en}
        </p>
        <p lang="hi">{t.hi}</p>
      </div>
      {!onCreate && (
        <button
          type="button"
          className="btn"
          id="quota-dismiss"
          onClick={() => {
            sessionStorage.setItem("quotaBannerHidden", "1");
            setHidden(true);
          }}
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

function Progress() {
  const n = useSyncExternalStore(writes.subscribe, writes.count);
  return (
    <div className="progress" id="progress" role="progressbar" aria-label="Saving" hidden={n === 0}>
      <i />
    </div>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const { state, offline } = useAppState();
  const { me, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar") === "collapsed");
  const [tails, setTails] = useState<Partial<Record<PageId, string>>>({});
  const toggle = () => {
    localStorage.setItem("sidebar", collapsed ? "open" : "collapsed");
    setCollapsed(!collapsed);
  };
  const live = !!(state?.job || state?.autorun);
  const tail = tails[route.page];
  const menu = collapsed ? "Show menu" : "Hide menu";

  useEffect(() => {
    document.title = `${TITLE[route.page]} · Shorts Agent`;
    scrollTo(0, 0);
  }, [route.page]);

  return (
    <CrumbContext.Provider value={(page, text) => setTails((t) => (t[page] === text ? t : { ...t, [page]: text }))}>
      <div className={`app${collapsed ? " collapsed" : ""}`}>
        <aside className="sidebar" aria-label="Sections">
          <div className="brand">
            <i aria-hidden="true">▶</i>
            <span>Shorts Agent</span>
            <button type="button" className="sidetoggle" id="sidetoggle" aria-controls="sidenav" aria-expanded={!collapsed} aria-label={menu} title={menu} onClick={toggle}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
          </div>
          <nav className="nav" id="sidenav">
            {[...NAV, ...(me.owner && me.enabled ? (["admin"] as const) : [])].map((id) => (
              <a key={id} href={`/dashboard/${id}`} data-page={id} aria-current={route.page === id ? "page" : undefined} aria-label={collapsed ? TITLE[id] : undefined} title={collapsed ? TITLE[id] : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg>
                <span>{TITLE[id]}</span>
                {id === "runs" && <i className="live" hidden={!live} title="A video is being made" />}
              </a>
            ))}
          </nav>
          {me.email && (
            <div className="who" id="who">
              <span title={me.email}>{me.email}</span>
              <Button id="b-logout" aria-label="Log out" title="Log out" action={logout}>Log out</Button>
            </div>
          )}
        </aside>
        <main className="main">
          <Progress />
          <nav className="crumbs" id="crumbs" aria-label="Breadcrumb">
            <a href="/dashboard/runs">Shorts Agent</a>
            <span className="sep" aria-hidden="true">›</span>
            <b>{TITLE[route.page]}</b>
            {tail && (
              <>
                <span className="sep" aria-hidden="true">›</span>
                <span>{tail}</span>
              </>
            )}
          </nav>
          {offline && (
            <p className="band err" role="alert" style={{ paddingBottom: 0 }}>
              The backend isn't answering: is <code>npm run dashboard</code> (or <code>cli dashboard</code>) still running?
            </p>
          )}
          {state && quotaFull(state.dailyVideos) && <QuotaBanner limit={state.dailyVideos.limit ?? 0} onCreate={route.page === "create"} />}
          {state?.waiting && (
            <p className="band waiting" id="waiting" role="status">
              <span>
                Your {state.waiting.topic ? <>video about <b>{state.waiting.topic}</b></> : "video"} is waiting for the server: <b>{ordinal(state.waiting.place)} in line</b>. It starts by itself.
              </span>
              <Button id="waiting-cancel" action={() => post("/api/queue/cancel")}>Cancel</Button>
            </p>
          )}
          {children}
        </main>
      </div>
    </CrumbContext.Provider>
  );
}
