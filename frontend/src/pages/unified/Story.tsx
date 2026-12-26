// E48 S48.5 (#179): "Is this story right?": read it, change any line, say yes.
import { useState } from "react";
import type { AppUsage, IdeaSet } from "@contract";
import { post } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { Button } from "../../ui/Button.tsx";
import { useUndo } from "../../ui/undo.tsx";

const THEMES = [
  ["bright", "Bright drawings", "warm and friendly"],
  ["night", "Night", "dark with bright lines"],
  ["chalkboard", "Chalkboard", "like a classroom"],
  ["notebook", "Notebook", "black ink on lined paper"],
] as const;

const CAPTIONS = [
  ["box", "Box", "white on black"],
  ["pop", "Pop", "the key word stands out"],
  ["karaoke", "Karaoke", "words light up in time"],
  ["outline", "Bold outline", "big, no box"],
] as const;

export function Story({ set, use, onSaved, onNext }: { set: IdeaSet; use: AppUsage | null; onSaved: (s: IdeaSet) => void; onNext: () => void }) {
  const [lines, setLines] = useState(() => set.story!.lines.map((l) => l.text));
  const [failed, setFailed] = useState("");
  const undo = useUndo();
  const left = use ? Math.max(0, use.videos.limit - use.videos.used) : null;

  const run = async (what: () => Promise<void>) => {
    setFailed("");
    try {
      await what();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };
  /** Saves changed lines; the video says exactly these words. */
  const save = async (): Promise<IdeaSet> => {
    const next = set.story!.lines.map((l, i) => ({ ...l, text: (lines[i] ?? "").trim() || l.text }));
    if (next.every((l, i) => l.text === set.story!.lines[i]!.text)) return set;
    const saved = await post<IdeaSet>("/api/app/sets/update", { id: set.id, version: set.version, story: { ...set.story, lines: next } });
    onSaved(saved);
    return saved;
  };
  const [theme, setTheme] = useState(set.videoTheme ?? "bright");
  const [captions, setCaptions] = useState(set.videoCaptions ?? "box");
  const yes = () =>
    run(async () => {
      const saved = await save();
      await post("/api/app/sets/video", { id: saved.id, theme, captions });
      onNext();
    });
  const leaveOut = () =>
    run(async () => {
      const saved = await save();
      const kinds = saved.kinds.length ? saved.kinds : (["video", "carousel", "text", "image", "short"] as const);
      const without = await post<IdeaSet>("/api/app/sets/update", { id: saved.id, version: saved.version, kinds: kinds.filter((k) => k !== "video") });
      onSaved(without);
      undo({ text: "Video removed from this set.", undo: async () => onSaved(await post<IdeaSet>("/api/app/sets/update", { id: without.id, version: without.version, kinds })) });
      onNext();
    });

  const yesButton = (
    <Button main className="u-yes" action={yes} disabled={left === 0 && !set.videoAsked}>
      Yes, make the video
    </Button>
  );

  return (
    <div id="c-story">
      <h2>Is this story right?</h2>
      <p>
        {lines.length} scenes, about 60 seconds. Click a line to change it.
        {left !== null && left > 0 && ` Making it uses 1 of your ${left} videos left this month.`}
      </p>
      {yesButton}
      {set.story!.cautions.map((c) => (
        <p className="small" key={c}>
          {c}
        </p>
      ))}
      <ol className="uscenes">
        {lines.map((text, i) => (
          <li key={i}>
            <textarea aria-label={`Scene ${i + 1}`} rows={2} maxLength={220} value={text} onChange={(e) => setLines(lines.map((t, j) => (j === i ? e.target.value : t)))} onBlur={() => void run(async () => void (await save()))} />
          </li>
        ))}
      </ol>
      <p className="small">
        Voice and look come from your settings. <a href={dashboardPath("settings")}>Change look</a>
      </p>
      <div className="urowset">
        <fieldset className="uthemes">
          <legend>Look</legend>
          {THEMES.map(([id, name, what]) => (
            <label key={id}>
              <input type="radio" name="theme" checked={theme === id} disabled={!!set.videoAsked} onChange={() => setTheme(id)} />
              <b>{name}</b> <span className="small">{what}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="uthemes">
          <legend>Captions</legend>
          {CAPTIONS.map(([id, name, what]) => (
            <label key={id}>
              <input type="radio" name="captions" checked={captions === id} disabled={!!set.videoAsked} onChange={() => setCaptions(id)} />
              <b>{name}</b> <span className="small">{what}</span>
            </label>
          ))}
        </fieldset>
        {yesButton}
        {set.mode === "week" && <Button action={leaveOut}>Leave the video out</Button>}
      </div>
      {failed && (
        <p className="small err" role="alert">
          {failed}
        </p>
      )}
    </div>
  );
}
