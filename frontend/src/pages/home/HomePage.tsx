// E35 (issue #51): "Where do you want to grow today?": the platform picker after sign-in. Two workspaces: the Shorts
// & Reels studio (everything that was here before) and LinkedIn posts. Shown only while sections.linkedin is on.
import type { VideoList } from "@contract";
import { usePolled } from "../../api/AppState.tsx";
import { useAuth } from "../../app/Auth.tsx";
import { greeting, shortsStats } from "../../lib/workspaces.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

export function HomePage(_: PageProps) {
  const { me, logout } = useAuth();
  const videos = usePolled<VideoList>("/api/videos", 30_000);
  const shorts = shortsStats(videos.data?.videos ?? null);

  return (
    <div className="picker page" id="picker" data-page="home">
      <header className="pickbar">
        <span className="pickbrand">
          <i aria-hidden="true">▶</i> Let's Go Social
        </span>
        {me.email && (
          <span className="pickwho">
            <span title={me.email}>{me.email}</span>
            <Button id="pick-logout" action={logout}>Log out</Button>
          </span>
        )}
      </header>
      <main className="pickmain">
        <p className="pickhi">{greeting(me.email)}</p>
        <h1>Where do you want to grow today?</h1>
        <p className="picksub">Pick a workspace. Each one has its own planner, drafts and approvals. You can switch any time from the top-left menu.</p>
        <div className="pickcards">
          <a className="pickcard" id="pick-shorts" href="/dashboard/runs">
            <span className="picklogo yt" aria-hidden="true">
              <svg viewBox="0 0 24 24"><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="M10 9.2v5.6l4.8-2.8z" /></svg>
            </span>
            <span className="pickkind">YouTube &amp; Instagram</span>
            <b className="pickname">Shorts &amp; Reels</b>
            <span className="pickdesc">AI shorts: research, script, voice, video, your approval, then publish. Everything you use today.</span>
            <span className="pickstats" id="pick-shorts-stats">
              {shorts ? <>{shorts.made} · {shorts.waiting}</> : "Your studio"}
            </span>
            <span className="pickgo">Open Shorts studio →</span>
          </a>
          <a className="pickcard" id="pick-linkedin" href="/dashboard/li-setup">
            <span className="picklogo li" aria-hidden="true">
              <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3.5" /><path d="M7.5 10.5v6M7.5 7.5v.01M11 16.5v-6M11 13c0-1.6 1.1-2.6 2.5-2.6s2.5 1 2.5 2.6v3.5" /></svg>
            </span>
            <span className="pickkind">LinkedIn <em className="picknew">New</em></span>
            <b className="pickname">Posts</b>
            <span className="pickdesc">A daily LinkedIn post in your voice, from your experience. Plan on a calendar, AI drafts it, you approve every post.</span>
            <span className="pickstats">Text · Image · PDF carousel · Poll</span>
            <span className="pickgo">Set up LinkedIn →</span>
          </a>
        </div>
        <p className="pickfoot">One login, one plan. Your profile and voice are shared across both workspaces.</p>
      </main>
    </div>
  );
}
