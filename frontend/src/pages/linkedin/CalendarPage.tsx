// E36 (S36.5, issue #57): the content calendar. Add what you want to say on a day; the AI drafts it the evening before
// (S36.6), then waits for you. Month and week views, posts coloured by status, the posting days marked.
import { useEffect, useState } from "react";
import type { LinkedInPost, LinkedInPosts, LinkedInProfile, LiPostType } from "@contract";
import { ApiFailure, get, post } from "../../api/client.ts";
import { useAppState, usePolled } from "../../api/AppState.tsx";
import { addDays } from "../../lib/format.ts";
import { weekDays, weekStart, monthTitle } from "../../lib/calendar.ts";
import { addMonths, DAYS, dayLabel, monthWeeks, POST_TYPES, STATUS, weekdayOf } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

const typeName = (t: LinkedInPost["type"]) => (t === "auto" ? "AI picks" : (POST_TYPES.find(([id]) => id === t)?.[1] ?? t));
const errText = (e: unknown) => (e instanceof ApiFailure || e instanceof Error ? e.message : String(e));

/** The add / edit form for one day (or one post). Module level, so the 30 s poll never resets what's typed. */
function IdeaForm({ day, edit, types, onDone }: { day: string; edit: LinkedInPost | null; types: LiPostType[]; onDone: () => Promise<void> }) {
  const [type, setType] = useState<LinkedInPost["type"]>(edit?.type ?? "auto");
  const [about, setAbout] = useState(edit?.about ?? "");
  const [thoughts, setThoughts] = useState(edit?.thoughts ?? "");
  const [when, setWhen] = useState(edit?.day ?? day);
  const [msg, setMsg] = useState("");
  const offered = POST_TYPES.filter(([id]) => types.includes(id) || id === edit?.type);
  const save = async () => {
    setMsg("");
    try {
      if (edit) await post("/api/linkedin/posts/edit", { id: edit.id, day: when, type, about, thoughts });
      else await post("/api/linkedin/posts", { day, type, about, thoughts });
      await onDone();
    } catch (e) {
      setMsg(errText(e));
    }
  };
  return (
    <form
      className="liform"
      id="li-idea"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2>{edit ? `Edit the post for ${dayLabel(edit.day)}` : `Add a post for ${dayLabel(day)}`}</h2>
      <label>
        Post type
        <select id="li-idea-type" value={type} onChange={(e) => setType(e.target.value as LinkedInPost["type"])}>
          {offered.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          <option value="auto">Let AI choose</option>
        </select>
      </label>
      <label>
        What's it about?
        <input id="li-idea-about" value={about} maxLength={300} placeholder="Why we moved our video pipeline to one VM" onChange={(e) => setAbout(e.target.value)} />
      </label>
      <label>
        Your thoughts (optional)
        <textarea id="li-idea-thoughts" rows={4} maxLength={2000} value={thoughts} placeholder="What happened, what you learned, a number that surprised you…" onChange={(e) => setThoughts(e.target.value)} />
      </label>
      {edit && edit.status !== "posted" && (
        <label>
          Day
          <input id="li-idea-day" type="date" value={when} onChange={(e) => setWhen(e.target.value || when)} />
        </label>
      )}
      {msg && (
        <p className="small err" role="alert" id="li-idea-msg">
          {msg}
        </p>
      )}
      <div className="bar">
        <Button main id="li-idea-save" type="submit" disabled={about.trim().length < 3} action={save}>
          {edit ? "Save" : "Save idea"}
        </Button>
        {edit?.status === "idea" && (
          <Button
            id="li-idea-draft"
            disabled={about.trim().length < 3}
            action={async () => {
              setMsg("");
              try {
                await post("/api/linkedin/posts/edit", { id: edit.id, day: when, type, about, thoughts });
                await post("/api/linkedin/posts/draft", { id: edit.id });
                await onDone();
              } catch (e) {
                setMsg(errText(e));
              }
            }}
          >
            Draft it now
          </Button>
        )}
        {edit && (
          <Button
            id="li-idea-delete"
            action={async () => {
              if (!confirm("Delete this post?")) return;
              await post("/api/linkedin/posts/delete", { id: edit.id });
              await onDone();
            }}
          >
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}

export function CalendarPage({ params }: PageProps) {
  const { state } = useAppState();
  const today = state?.today ?? new Date().toISOString().slice(0, 10);
  // From Drafts (S36.7): ?add=<day> opens the add form, ?post=<id>&day=<day> opens that post.
  const isDay = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const openDay = isDay(params.get("add")) ? params.get("add") : isDay(params.get("day")) ? params.get("day") : null;
  const openPost = params.get("post");
  const [cursor, setCursor] = useState<string | null>(openDay);
  const at = cursor ?? today;
  const [view, setView] = useState<"month" | "week">("month");
  const [sel, setSel] = useState<{ day: string; post: LinkedInPost | null } | null>(openDay && !openPost ? { day: openDay, post: null } : null);
  const [profile, setProfile] = useState<LinkedInProfile | null>(null);
  useEffect(() => void get<LinkedInProfile>("/api/linkedin/profile").then(setProfile, () => undefined), []);
  const weeks = view === "month" ? monthWeeks(at) : [weekDays(weekStart(at))];
  const from = weeks[0]![0]!;
  const to = weeks.at(-1)!.at(-1)!;
  const data = usePolled<LinkedInPosts>(`/api/linkedin/posts?from=${from}&to=${to}`, 30_000);
  const wanted = openPost ? data.data?.posts.find((p) => p.id === openPost) : undefined;
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (wanted && !opened) {
      setOpened(true);
      setSel({ day: wanted.day, post: wanted });
    }
  }, [wanted, opened]);
  const byDay = new Map<string, LinkedInPost[]>();
  for (const p of data.data?.posts ?? []) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p]);
  const postDays = new Set(profile?.rhythm.days ?? []);
  const month = at.slice(0, 7);
  const move = (n: number) => setCursor(view === "month" ? addMonths(at, n) : addDays(at, 7 * n));

  if (profile && profile.step !== "done")
    return (
      <section className="page band" data-page="li-calendar">
        <h1>Content calendar</h1>
        <p className="dempty" id="li-finish-setup">
          Finish setting up first: it takes about 3 minutes. <a href={profile.source ? "/dashboard/li-profile?setup=1" : "/dashboard/li-setup"}>Continue setup →</a>
        </p>
      </section>
    );

  return (
    <section className="page band" data-page="li-calendar">
      <h1>Content calendar</h1>
      <p className="lisub">Add what you want to say on a day. The AI drafts it the evening before, then waits for you.</p>
      <div className="licalbar">
        <div className="bar" style={{ marginTop: 0 }}>
          <button type="button" id="li-prev" aria-label={view === "month" ? "Previous month" : "Previous week"} onClick={() => move(-1)}>
            ‹
          </button>
          <b id="li-month">{view === "month" ? monthTitle(at) : `Week of ${dayLabel(from)}`}</b>
          <button type="button" id="li-next" aria-label={view === "month" ? "Next month" : "Next week"} onClick={() => move(1)}>
            ›
          </button>
        </div>
        <div className="seg" role="group" aria-label="View">
          {(["week", "month"] as const).map((v) => (
            <button key={v} type="button" id={`li-view-${v}`} aria-pressed={view === v} onClick={() => setView(v)}>
              {v === "week" ? "Week" : "Month"}
            </button>
          ))}
        </div>
        <ul className="lilegend" aria-label="Legend">
          {Object.entries(STATUS).map(([k, v]) => (
            <li key={k} className={`st-${k}`}>
              {v}
            </li>
          ))}
        </ul>
      </div>
      <div className="licalwrap">
        <table className={`lical ${view}`} id="li-cal">
          <thead>
            <tr>
              {DAYS.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w[0]}>
                {w.map((d) => {
                  const posts = byDay.get(d) ?? [];
                  const cls = [d.slice(0, 7) !== month && view === "month" ? "other" : "", d === today ? "today" : "", postDays.has(weekdayOf(d)) ? "postday" : "", d < today ? "past" : ""].filter(Boolean).join(" ");
                  return (
                    <td key={d} className={cls} data-day={d}>
                      <button type="button" className="liday" aria-label={`Add a post for ${dayLabel(d)}`} onClick={() => setSel({ day: d, post: null })}>
                        {Number(d.slice(8))}
                      </button>
                      {posts.map((p) => (
                        <button key={p.id} type="button" className={`lipost st-${p.status}`} data-post={p.id} onClick={() => setSel({ day: d, post: p })}>
                          <span className="sr">{STATUS[p.status]}: </span>
                          {p.about}
                        </button>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <aside className="licard liside" aria-live="polite">
          {sel ? (
            <IdeaForm
              key={`${sel.day}-${sel.post?.id ?? "new"}`}
              day={sel.day}
              edit={sel.post}
              types={profile?.postTypes ?? ["text"]}
              onDone={async () => {
                setSel(null);
                await data.reload();
              }}
            />
          ) : (
            <p className="small">Pick a day to add a post, or a post to edit it. Empty posting days use your content pillars. Nothing is posted without your approval.</p>
          )}
          {sel?.post && sel.post.versions.length > 0 && (
            <a className="btnlink" href={`/dashboard/li-review?post=${sel.post.id}`}>
              Review the draft ({typeName(sel.post.type)})
            </a>
          )}
        </aside>
      </div>
    </section>
  );
}
