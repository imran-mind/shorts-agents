// The app shell: sidebar (collapsible to an icon rail), breadcrumb, top progress bar, and the current page.
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useAppState } from "../api/AppState.tsx";
import { get, post, writes } from "../api/client.ts";
import type { LinkedInPosts } from "@contract";
import { ordinal } from "../lib/format.ts";
import { quotaBanner, quotaFull } from "../lib/quota.ts";
import { Button } from "../ui/Button.tsx";
import { useAuth } from "./Auth.tsx";
import { useFeatures } from "./Features.tsx";
import { TITLE, workspaceOf, type PageId, type Route, type Workspace } from "./router.ts";
import { rememberWorkspace } from "../lib/workspaces.ts";

const ICONS: Partial<Record<PageId, ReactNode>> = {
  admin: (<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .8 3.2 2.6 3.5 5.5" /></>),
  profile: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>),
  create: (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" /></>),
  runs: (<><circle cx="5" cy="6" r="2.5" /><circle cx="19" cy="6" r="2.5" /><circle cx="12" cy="18" r="2.5" /><path d="M7.5 6h9M6.5 8l4 8M17.5 8l-4 8" /></>),
  drafts: (<><rect x="5" y="2.5" width="14" height="19" rx="3" /><path d="M10.5 9.5v5l4-2.5z" /></>),
  analytics: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  comments: <path d="M4 5h16v11H9l-5 4z" />,
  guide: <path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6zM8.5 12l2.5 2.5 4.5-5" />,
  studio: (<><rect x="9" y="2.5" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v4M8.5 21.5h7" /></>),
  // E35: the LinkedIn workspace
  "li-calendar": (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M7.5 14h2M11 14h2M14.5 14h2M7.5 17.5h2M11 17.5h2" /></>),
  "li-drafts": (<><path d="M6 2.5h8l4 4v15H6z" /><path d="M14 2.5v4h4M9 12h6M9 15.5h6" /></>),
  "li-profile": (<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>),
  "li-rhythm": (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
};
const SWITCH_ICON = <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />;
/** E35: the workspace names, as the shell shows them. */
const WS_NAME: Record<Workspace, string> = { shorts: "Shorts & Reels", linkedin: "LinkedIn" };
/** E35: the LinkedIn workspace's menu (its phone tab bar shows the same four, then Switch). */
const NAV_LI = ["li-calendar", "li-drafts", "li-profile", "li-rhythm"] as const;
const SHORT_LI: Partial<Record<PageId, string>> = { "li-calendar": "Calendar", "li-drafts": "Drafts", "li-profile": "Profile", "li-rhythm": "Rhythm" };
const NAV = ["profile", "create", "studio", "runs", "drafts", "analytics", "comments", "guide"] as const;
/** #17: the phone's bottom tab bar: the four most-used sections; the rest are under More. */
const TABS = ["create", "runs", "drafts", "profile"] as const;
const SHORT: Partial<Record<PageId, string>> = { create: "Create", runs: "Generation", drafts: "Drafts", profile: "Profile" };
const MORE_ICON = (<><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></>);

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
  const [more, setMore] = useState(false);
  const { visible } = useFeatures();
  // E35: the workspace this page belongs to decides the menu; the switch shows while LinkedIn is on.
  const ws = workspaceOf(route.page);
  // S36.7: the LinkedIn menu's Drafts count = posts waiting for review; read again after every save.
  const saving = useSyncExternalStore(writes.subscribe, writes.count);
  const [toReview, setToReview] = useState(0);
  useEffect(() => {
    if (ws !== "linkedin" || saving > 0) return;
    let live = true;
    get<LinkedInPosts>("/api/linkedin/posts").then((d) => live && setToReview(d.posts.filter((p) => p.status === "review").length), () => undefined);
    return () => void (live = false);
  }, [ws, saving, route.page]);
  const switchable = visible("linkedin");
  useEffect(() => {
    if (switchable) rememberWorkspace(localStorage, me.email, ws);
  }, [switchable, me.email, ws]);
  // E32: Recording Studio only while its section is on (features.yml).
  const pages: readonly PageId[] =
    ws === "linkedin" ? NAV_LI : [...NAV.filter((id) => id !== "studio" || visible("recordingStudio")), ...(me.owner && me.enabled ? (["admin"] as const) : [])];
  const tabs: readonly PageId[] = ws === "linkedin" ? NAV_LI : TABS;
  const short = ws === "linkedin" ? SHORT_LI : SHORT;
  const extra = pages.filter((id) => !tabs.includes(id));
  // A nested page (one video's workflow) gets a back button in the phone's top bar.
  const back = route.page === "runs" && route.params.get("run") ? "/dashboard/drafts?show=all" : null;

  // The More sheet: closes on navigation, Escape and a tap outside; the page behind doesn't scroll while it's open.
  useEffect(() => setMore(false), [route.page, route.params]);
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    document.addEventListener("keydown", esc);
    document.body.classList.add("locked");
    document.getElementById("more-sheet")?.querySelector<HTMLElement>("a,button")?.focus();
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.classList.remove("locked");
    };
  }, [more]);

  useEffect(() => {
    document.title = `${TITLE[route.page]} · ${ws === "linkedin" ? "LinkedIn · Let's Go Social" : "Shorts Agent"}`;
    scrollTo(0, 0);
  }, [route.page, ws]);

  return (
    <CrumbContext.Provider value={(page, text) => setTails((t) => (t[page] === text ? t : { ...t, [page]: text }))}>
      <div className={`app${collapsed ? " collapsed" : ""}`}>
        <aside className="sidebar" aria-label="Sections">
          <div className="brand">
            <i aria-hidden="true">▶</i>
            {switchable ? (
              <span className="wsname">
                <a href="/dashboard/home" id="to-home" title="All workspaces">Let's Go Social</a>
                <small id="ws-name">{WS_NAME[ws]}</small>
              </span>
            ) : (
              <span>Shorts Agent</span>
            )}
            {switchable && (
              <a className="wsswitch" id="ws-switch" href="/dashboard/home" aria-label="Switch workspace" title="Switch workspace">
                <svg viewBox="0 0 24 24" aria-hidden="true">{SWITCH_ICON}</svg>
              </a>
            )}
            <button type="button" className="sidetoggle" id="sidetoggle" aria-controls="sidenav" aria-expanded={!collapsed} aria-label={menu} title={menu} onClick={toggle}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
          </div>
          <nav className="nav" id="sidenav">
            {pages.map((id) => (
              <a key={id} href={`/dashboard/${id}`} data-page={id} aria-current={route.page === id ? "page" : undefined} aria-label={TITLE[id]} title={TITLE[id]}>
                <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg>
                <span>{TITLE[id]}</span>
                {id === "runs" && <i className="live" hidden={!live} title="A video is being made" />}
                {id === "li-drafts" && toReview > 0 && (
                  <i className="navcount" id="li-drafts-count" title={`${toReview} waiting for your review`}>
                    {toReview}
                  </i>
                )}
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
          <header className="appbar" id="appbar">
            {back ? (
              <a className="appback" href={back} aria-label="Back to your videos">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
              </a>
            ) : (
              <i className="appmark" aria-hidden="true">▶</i>
            )}
            <b id="appbar-title">{TITLE[route.page]}</b>
            {live && <i className="live" title="A video is being made" />}
            {switchable && (
              <a className="wsswitch" id="appbar-switch" href="/dashboard/home" aria-label="Switch workspace" title="Switch workspace">
                <svg viewBox="0 0 24 24" aria-hidden="true">{SWITCH_ICON}</svg>
              </a>
            )}
          </header>
          <nav className="crumbs" id="crumbs" aria-label="Breadcrumb">
            <a href={ws === "linkedin" ? "/dashboard/li-calendar" : "/dashboard/runs"}>{ws === "linkedin" ? "LinkedIn" : "Shorts Agent"}</a>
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
        <nav className="tabbar" id="tabbar" aria-label="Sections">
          {tabs.map((id) => (
            <a key={id} href={`/dashboard/${id}`} data-tab={id} aria-current={route.page === id ? "page" : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg>
              <span>{short[id]}</span>
              {id === "runs" && live && <i className="live" title="A video is being made" />}
            </a>
          ))}
          {ws === "linkedin" ? (
            <a href="/dashboard/home" id="tab-switch">
              <svg viewBox="0 0 24 24" aria-hidden="true">{SWITCH_ICON}</svg>
              <span>Switch</span>
            </a>
          ) : (
          <button type="button" id="tab-more" aria-haspopup="dialog" aria-expanded={more} aria-current={extra.includes(route.page as never) ? "page" : undefined} onClick={() => setMore(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{MORE_ICON}</svg>
            <span>More</span>
          </button>
          )}
        </nav>
        {more && (
          <div className="sheetback" onClick={() => setMore(false)}>
            <div className="sheet" id="more-sheet" role="dialog" aria-modal="true" aria-label="More" onClick={(e) => e.stopPropagation()}>
              <i className="grab" aria-hidden="true" />
              <nav aria-label="More sections">
                {extra.map((id) => (
                  <a key={id} href={`/dashboard/${id}`} data-page={id} aria-current={route.page === id ? "page" : undefined} onClick={() => setMore(false)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg>
                    <span>{TITLE[id]}</span>
                  </a>
                ))}
              </nav>
              {me.email && (
                <div className="sheetwho">
                  <span>{me.email}</span>
                  <Button id="sheet-logout" action={logout}>Log out</Button>
                </div>
              )}
              <button type="button" className="sheetclose" id="more-close" onClick={() => setMore(false)}>Close</button>
            </div>
          </div>
        )}
      </div>
    </CrumbContext.Provider>
  );
}
