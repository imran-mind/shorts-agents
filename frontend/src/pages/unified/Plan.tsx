// E48 S48.2 (#176): "Here is your week": pick what to make.
import { useState } from "react";
import type { AppUsage, IdeaSet, PostKind, PostPlatform } from "@contract";
import { post } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { PLATFORMS } from "../../lib/status.ts";
import { Points } from "./Points.tsx";
import { planUse } from "../../lib/uses.ts";

const KINDS: { kind: PostKind; name: string; platforms: PostPlatform[] }[] = [
  { kind: "video", name: "Short video", platforms: ["youtube", "instagram"] },
  { kind: "carousel", name: "Carousel", platforms: ["linkedin", "instagram", "x"] },
  { kind: "text", name: "Text post", platforms: ["linkedin", "instagram", "x"] },
  { kind: "image", name: "Photo post", platforms: ["linkedin", "instagram", "x"] },
  { kind: "short", name: "Short post", platforms: ["linkedin", "instagram", "x"] },
  { kind: "pdf", name: "PDF guide", platforms: ["linkedin", "instagram", "x"] },
];
const FIRST = KINDS.slice(0, 5).map((k) => k.kind);

export function Plan({ set, use, onEdit, onSaved, onPicked }: { set: IdeaSet; use: AppUsage | null; onEdit: () => void; onSaved: (s: IdeaSet) => void; onPicked: (s: IdeaSet) => void }) {
  const noVideos = !!use && use.videos.used >= use.videos.limit;
  const [picked, setPicked] = useState<PostKind[]>(set.kinds.length ? set.kinds : FIRST);
  const [failed, setFailed] = useState("");
  const kinds = KINDS.map((k) => k.kind).filter((k) => picked.includes(k) && !(noVideos && k === "video"));
  const uses = use && planUse(use, kinds);

  const make = async () => {
    setFailed("");
    try {
      onPicked(await post<IdeaSet>("/api/app/sets/update", { id: set.id, version: set.version, kinds }));
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div id="c-plan">
      <h2>Here is your week. Change anything.</h2>
      <p>Each post teaches something different.</p>
      <p>
        <b>{set.idea || set.sources[0]?.name}</b>{" "}
        <button type="button" className="ulink" onClick={onEdit}>
          Edit
        </button>
      </p>
      {set.points.length > 0 && <Points set={set} onSaved={onSaved} />}
      <h3>We will make</h3>
      <ul className="ulines">
        {KINDS.map((k) => {
          const off = noVideos && k.kind === "video";
          return (
            <li key={k.kind}>
              <label className="uplan">
                <input type="checkbox" id={`k-${k.kind}`} disabled={off} checked={!off && picked.includes(k.kind)} onChange={(e) => setPicked(e.target.checked ? [...picked, k.kind] : picked.filter((p) => p !== k.kind))} />
                <span>
                  <b>{k.name}</b>
                  <span>{off ? "No videos left this month" : set.angles?.[k.kind]}</span>
                </span>
              </label>
              <small>{k.platforms.map((p) => PLATFORMS[p]).join(", ")}</small>
            </li>
          );
        })}
      </ul>
      {uses && (
        <p className="small" id="c-uses">
          {uses.line}
        </p>
      )}
      <Button main id="c-make" disabled={!kinds.length || !!uses?.blocked} action={make}>
        {kinds.length ? `Make ${kinds.length} draft${kinds.length === 1 ? "" : "s"}` : "Pick at least one"}
      </Button>
      {failed && (
        <p className="small err" role="alert">
          {failed}
        </p>
      )}
    </div>
  );
}
