// The pipeline graph as data, wire geometry, and each step's status from the state. Pure: no React, no DOM.
import type { AppState, RunView } from "@contract";

export interface GraphNode {
  id: string;
  x: number;
  y: number;
  t: string;
  d: string;
  io: string;
  ai?: boolean;
  kind?: "store";
}
export const NODES: GraphNode[] = [
  { id: "trigger", x: 40, y: 90, t: "Daily start", d: "Starts the run on a scheduled day, or press Run.", io: "Nothing → starts the pipeline" },
  { id: "research", x: 290, y: 90, t: "Web research", ai: true, d: "Researches the topic on the web (or, with no topic, picks fresh news in your genre) into a brief: facts with their sources, angles and myths. Other creators' Shorts are not studied.", io: "Topic or genre → research brief with sources" },
  { id: "hooks", x: 540, y: 90, t: "Hooks", ai: true, d: "Hooks come from your hook bank: generic patterns and your own hits.", io: "Hook bank → script" },
  { id: "strategy", x: 790, y: 90, t: "Strategy", ai: true, d: "Picks today's topic: proven, not made yet, obeying every lesson.", io: "Content map + lessons → topic" },
  { id: "script", x: 1040, y: 90, t: "Script", ai: true, d: "Writes a loop script around a proven hook.", io: "Topic + hook → script" },
  { id: "factcheck", x: 1290, y: 90, t: "Fact check", ai: true, d: "Web-searches every claim; a major flag sends lines back for a rewrite.", io: "Script → pass or flags" },
  { id: "bank", x: 560, y: 220, t: "Hook bank", kind: "store", d: "Opening lines that worked, with how well each did.", io: "data/hook-bank.json" },
  { id: "map", x: 810, y: 220, t: "Content map", kind: "store", d: "Every topic with its status: idea, proven, today, made or remix.", io: "data/content-map.json" },
  { id: "lessons", x: 1060, y: 220, t: "Lessons", kind: "store", d: "Rules learned from flops. Every script must follow them.", io: "data/lessons.json" },
  // E38 (issue #89): 3D Gadget Showcase videos only: the specs are looked up, then the creator reviews them.
  { id: "specs", x: 40, y: 220, t: "Spec research", ai: true, d: "3D Gadget Showcase: looks up the gadget's specs on the maker's pages, each with its source.", io: "Gadget → specs + sources" },
  { id: "specreview", x: 290, y: 220, t: "Spec review", d: "You check the specs and pick 4 to 8 to feature. Nothing is invented.", io: "Specs → featured specs" },
  // S41.3: the safety check runs beside the fact check (same column); the style is picked at the start, beside research.
  { id: "safety", x: 1290, y: 220, t: "Safety check", ai: true, d: "Runs beside the fact check: checks the script for sensitive advice, clickbait and closeness to your past videos. A rewritten script is checked again.", io: "Script → safe, review or high risk" },
  { id: "style", x: 1290, y: 360, t: "Pick a style", d: "Runs at the start, beside research: rotates the visual styles so results can be compared.", io: "Last styles → today's style" },
  { id: "video", x: 1040, y: 360, t: "Video build", ai: true, d: "Voice, scene plan, music and a contact sheet.", io: "Script → episode" },
  { id: "framecheck", x: 790, y: 360, t: "Frame check", ai: true, d: "Checks the contact sheet, fixes scenes, renders the MP4.", io: "Episode → MP4" },
  { id: "cover", x: 540, y: 360, t: "Cover + caption", ai: true, d: "Title, description, tags, pinned comment and the cover frame.", io: "Script → metadata + cover" },
  { id: "approval", x: 290, y: 360, t: "You approve", d: "Sent to your phone (or Video drafts) with Approve and Edit; waits for you.", io: "MP4 → your decision" },
  { id: "publish", x: 290, y: 600, t: "Post", d: "Schedules the upload, or makes an upload pack and a private copy until the API audit passes.", io: "MP4 + metadata → scheduled Short" },
  { id: "analytics", x: 790, y: 560, t: "Day-3 check", d: "Compares the video's views with your normal.", io: "Views → hit, normal or flop" },
  { id: "remix", x: 1040, y: 540, t: "Hit → remake", ai: true, d: "A hit gets 3 new hooks and a remix topic.", io: "Hit → hook bank + content map" },
  { id: "lesson", x: 1040, y: 660, t: "Flop → lesson", ai: true, d: "A flop gives one specific lesson for future scripts.", io: "Flop → lessons" },
];
export interface Edge {
  a: string;
  b: string;
  arc?: boolean;
  loop?: boolean;
  label?: string;
}
const e = (a: string, b: string, o: Omit<Edge, "a" | "b"> = {}): Edge => ({ a, b, ...o });
export const EDGES: Edge[] = [
  e("trigger", "research"), e("trigger", "specs", { label: "gadget" }), e("specs", "specreview"), e("specreview", "strategy", { arc: true }), e("research", "hooks"), e("hooks", "strategy"), e("strategy", "script"), e("script", "factcheck"),
  e("factcheck", "script", { arc: true, label: "rewrite" }),
  e("hooks", "bank"), e("bank", "script", { loop: true }), e("map", "strategy", { loop: true }), e("lessons", "script", { loop: true }),
  e("script", "safety"), e("factcheck", "video"), e("safety", "video"), e("style", "video"), e("video", "framecheck"), e("framecheck", "cover"), e("cover", "approval"), e("approval", "publish"),
  e("publish", "analytics", { label: "3 days" }), e("analytics", "remix", { label: "hit" }), e("analytics", "lesson", { label: "flop" }),
];
export const GROUPS: [string, number, number, number, number][] = [
  ["Research and write", 20, 50, 1500, 250],
  ["Make the video", 20, 330, 1500, 130],
  ["Post and learn", 20, 510, 1300, 240],
];
export const WORLD = { w: 1560, h: 780 };

export type Pos = { x: number; y: number };
export type Dim = [number, number];

/** An SVG path between two nodes (sides when level, top/bottom otherwise) and where its label goes. */
export function wire(A: Pos, [aw, ah]: Dim, B: Pos, [bw, bh]: Dim, arc = false): { d: string; lx: number; ly: number } {
  const ax = A.x + aw / 2, ay = A.y + ah / 2, bx = B.x + bw / 2, by = B.y + bh / 2;
  if (arc) return { d: `M${ax},${A.y} C${ax},${A.y - 70} ${bx},${B.y - 70} ${bx},${B.y}`, lx: (ax + bx) / 2, ly: A.y - 56 };
  let p: [number, number], q: [number, number], d: string;
  if (Math.abs(by - ay) < 50) {
    p = bx > ax ? [A.x + aw, ay] : [A.x, ay];
    q = bx > ax ? [B.x, by] : [B.x + bw, by];
    const m = (p[0] + q[0]) / 2;
    d = `M${p} C${m},${p[1]} ${m},${q[1]} ${q}`;
  } else {
    p = by > ay ? [ax, A.y + ah] : [ax, A.y];
    q = by > ay ? [bx, B.y] : [bx, B.y + bh];
    const m = (p[1] + q[1]) / 2;
    d = `M${p} C${p[0]},${m} ${q[0]},${m} ${q}`;
  }
  return { d, lx: (p[0] + q[0]) / 2, ly: (p[1] + q[1]) / 2 - 6 };
}

export type NodeState = "done" | "running" | "you" | "failed";
const PIPE = ["specs", "specreview", "research", "hooks", "strategy", "script", "factcheck", "safety", "style", "video", "framecheck", "cover", "approval", "publish"];
const APPROVAL: Record<string, string> = { asked: "waiting for you", "edit-asked": "waiting for your edit", edit: "making your edit", approved: "approved", retry: "making it again", rejected: "rejected" };

/** Each node's state and one-line summary for the shown run. */
export function statusOf(S: AppState): { st: Record<string, NodeState>; sub: Record<string, string> } {
  const st: Record<string, NodeState> = {};
  const sub: Record<string, string> = {};
  const r = S.run;
  if (!r) return { st, sub };
  const running = !!(S.job && ["plan", "run", "tick"].includes(S.job.cmd));
  // S41.3: several steps can run at once (`running`); older runs have only `current`.
  const now = r.running?.length ? r.running : r.current ? [r.current] : [];
  for (const id of PIPE) {
    if (r.done.includes(id)) st[id] = "done";
    else if (r.failed === id) st[id] = "failed";
    else if (now.includes(id) && running) st[id] = "running";
  }
  if (r.done.length) st.trigger = "done";
  const a = r.approval;
  if (a && !r.done.includes("approval")) {
    if (a.status === "asked" || a.status === "edit-asked") st.approval = "you";
    else if (a.status === "edit" || a.status === "retry") st.approval = "running";
    else if (a.status === "approved") st.approval = "done";
    else if (a.status === "rejected") st.approval = "failed";
  }
  // E28: the script waits for the creator's review (a "your turn" on the script step).
  if (r.review?.status === "waiting" && !r.failed) st.script = "you";
  // E38: a gadget showcase waits for the creator's spec review.
  if (r.gadget?.review?.status === "waiting" && !r.failed) st.specreview = "you";
  // E42 Phase 2 (S42.3): the creator's own script waits for their decisions on flagged claims.
  if (r.factReview?.status === "waiting" && !r.failed) st.factcheck = "you";
  const p = S.stores.posted.find((x) => x.episode === r.episode);
  if (p?.verdict) {
    st.analytics = "done";
    if (p.verdict.kind === "hit") st.remix = p.followedUp ? "done" : "running";
    if (p.verdict.kind === "flop") st.lesson = p.followedUp ? "done" : "running";
  }
  if (S.stores.hookBankCount) st.bank = "done";
  if (S.stores.contentMap.length) st.map = "done";
  if (S.stores.lessons.length) st.lessons = "done";
  sub.bank = `${S.stores.hookBankCount} hooks`;
  sub.map = `${S.stores.contentMap.length} topics`;
  sub.lessons = `${S.stores.lessons.length} lessons`;
  sub.trigger = r.date;
  if (r.genre) sub.research = r.genre;
  if (r.outliers) sub.research = `${r.outliers.length} outliers`; // an older run
  if (r.research) sub.research = `${r.research.facts.length} facts · ${r.research.sources.length} sources`; // S40.2
  if (r.hooks) sub.hooks = `${Array.isArray(r.hooks) ? r.hooks.length : 0} hooks`;
  if (r.topic) sub.strategy = r.topic.topic;
  if (r.script?.lines) sub.script = `${r.script.lines.length} lines${r.script.words ? `, ${r.script.words} words` : ""}`;
  if (r.review?.status === "waiting" && !r.failed) sub.script = "waiting for your review";
  if (r.gadget?.review?.status === "waiting" && !r.failed) sub.specreview = "waiting for your review";
  if (r.factReview?.status === "waiting" && !r.failed) sub.factcheck = "waiting for your review";
  else if (r.factcheck) sub.factcheck = r.factcheck.pass ? `passed, ${(r.factcheck.sources ?? []).length} sources` : `${(r.factcheck.flags ?? []).length} flags`;
  if (r.style) sub.style = r.style;
  if (r.safety?.verdict) sub.safety = r.safety.verdict === "safe" ? "Safe" : r.safety.verdict === "review" ? "Review" : "High risk";
  if (r.video) sub.video = `${r.episode ?? ""} · ${Math.round(r.video.duration ?? 0)} s`;
  if (r.render) sub.framecheck = `${r.render.mb ?? "?"} MB`;
  if (r.meta) sub.cover = r.meta.title;
  if (a) sub.approval = `${APPROVAL[a.status] ?? a.status} · v${a.version}`;
  if (r.publish) sub.publish = r.publish.mode === "pack" ? "upload pack" : "scheduled";
  if (p?.verdict) sub.analytics = p.verdict.kind + (p.verdict.multiple != null ? ` · ${p.verdict.multiple}×` : "");
  else if (p?.youtubeId) sub.analytics = `waiting for day ${S.rules.verdictDay}`;
  return { st, sub };
}

/** The state of a wire from its two ends. */
export function wireClass(s1: NodeState | undefined, s2: NodeState | undefined, edge: Edge, rewriting: boolean): { cls: string; live: boolean } {
  let cls = `wire${edge.loop ? " loop" : ""}`;
  let live = false;
  if (s1 === "done" && s2 === "done") cls += " done";
  else if (s1 === "done" && (s2 === "running" || s2 === "you")) (cls += " live"), (live = true);
  if (edge.arc && rewriting) cls += " done";
  return { cls, live };
}

/**
 * The topic Restart runs again: what the owner asked for, else what the run picked, else none (the AI picks).
 * Trimmed and capped like the API's prompt (300 characters).
 */
export function restartTopic(run: Pick<RunView, "requestedTopic" | "topic"> | null | undefined): string | undefined {
  const t = (run?.requestedTopic ?? run?.topic?.topic ?? "").trim().replace(/\s+/g, " ");
  return t ? t.slice(0, 300) : undefined;
}

/** What Restart asks before it starts a new run. */
export const restartQuestion = (topic: string | undefined) =>
  `Start a new run from the first step ${topic ? `about "${topic}"` : "on a topic the AI picks"}? ` +
  "It makes a video and costs a few dollars of Claude usage.";
