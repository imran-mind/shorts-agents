// E58 S58.6 (#246): pick once. Saved at once; what is left this month is counted in videos and posts, never money.
import { useEffect, useState } from "react";
import type { AppModels, AppUsage, ModelQuick } from "@contract";
import { get, post } from "../../../api/client.ts";
import { LoadError, Loading } from "../../../ui/states.tsx";

const QUICK: [ModelQuick, string, string][] = [["fast", "Fast", "Quick drafts for every day"], ["balanced", "Balanced", "Strong writing and a natural voice"], ["best", "Best", "For your most important posts"]];

export function Models() {
  const [m, setM] = useState<AppModels | null>(null);
  const [left, setLeft] = useState<AppUsage | null>(null);
  const [said, setSaid] = useState("");
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void get<AppModels>("/api/app/models").then(setM, () => setFailed(true));
  };
  useEffect(load, []);
  useEffect(() => void get<AppUsage>("/api/app/usage").then(setLeft, () => undefined), []);
  if (failed) return <LoadError onRetry={load} />;
  if (!m) return <Loading />;
  const save = (change: Partial<AppModels["picked"]>) =>
    post<AppModels>("/api/app/models", change).then(
      (next) => (setM(next), setSaid("Saved.")),
      (e: unknown) => setSaid(e instanceof Error ? e.message : String(e)),
    );
  const choose = (name: "writer" | "voice", label: string, all: AppModels["writers"]) =>
    all.length > 0 && (
      <label>
        <span>{label}</span>
        <select value={m.picked[name]} onChange={(e) => void save({ [name]: e.target.value })}>
          {!all.some((x) => x.id === m.picked[name]) && <option value={m.picked[name]}>{m.picked[name].split("/")[1]}</option>}
          {all.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <div id="u-models" className="ustack">
      <p>Pick once. Every new video and post uses it.</p>
      <fieldset>
        <legend>Quick choice</legend>
        <div className="uexamples">
          {QUICK.map(([k, label, what]) => (
            <button key={k} type="button" className="ucard" aria-pressed={m.mix === k} onClick={() => void save(m.quick[k])}>
              <b>{label}</b>
              <span>{what}</span>
            </button>
          ))}
        </div>
        {!m.mix && <p className="small">You are using your own mix.</p>}
      </fieldset>
      <p className="small">Or choose each model yourself. After each name: quality, then price</p>
      <label>
        <span>Video</span>
        <select value="remotion" disabled>
          <option value="remotion">Animated drawings</option>
        </select>
      </label>
      {choose("voice", "Audio", m.voices)}
      {m.warning && <p className="unote">{m.warning}</p>}
      {choose("writer", "Posts", m.writers)}
      {left && (
        <p className="small">
          Left this month: {Math.max(0, left.videos.limit - left.videos.used)} videos, {Math.max(0, left.posts.limit - left.posts.used)} posts.
        </p>
      )}
      <p role="status">{said}</p>
    </div>
  );
}
