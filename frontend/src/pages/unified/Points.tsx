// E48 S48.3 (#177): the main points, editable, and the pages they came from. Drafts and story read the saved points.
import { useState } from "react";
import type { IdeaSet, PlanPoint } from "@contract";
import { post } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { safeUrl } from "../../lib/format.ts";

export function Points({ set, onSaved }: { set: IdeaSet; onSaved: (s: IdeaSet) => void }) {
  const [edit, setEdit] = useState<string[] | null>(null);
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState("");
  const links = [...new Set(set.points.flatMap((p) => p.links))].filter((u) => safeUrl(u));

  const save = async () => {
    // A changed point is now the user's own words.
    const points: PlanPoint[] = set.points.map((p, i) => ((edit![i] ?? "").trim() === p.text ? p : { text: (edit![i] ?? "").trim(), links: p.links, own: true })).filter((p) => p.text);
    setFailed("");
    try {
      onSaved(await post<IdeaSet>("/api/app/sets/update", { id: set.id, version: set.version, points }));
      setEdit(null);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div id="c-points">
      <h3>Main points</h3>
      {edit ? (
        edit.map((text, i) => (
          <label className="udd uidea" key={i}>
            <span>Point {i + 1}</span>
            <textarea rows={2} maxLength={300} value={text} onChange={(e) => setEdit(edit.map((t, j) => (j === i ? e.target.value : t)))} />
          </label>
        ))
      ) : (
        <ol>
          {set.points.map((p, i) => (
            <li key={i}>{p.text}</li>
          ))}
        </ol>
      )}
      <div className="urowset">
        {edit ? (
          <Button action={save}>Save points</Button>
        ) : (
          <Button onClick={() => setEdit(set.points.map((p) => p.text))}>Edit points</Button>
        )}
        {links.length > 0 && (
          <Button aria-expanded={shown} onClick={() => setShown(!shown)}>
            {shown ? "Hide sources" : `See ${links.length} source${links.length === 1 ? "" : "s"}`}
          </Button>
        )}
      </div>
      {!links.length && <p className="small">No web pages here: these points come from your own words or files.</p>}
      {shown && (
        <ul>
          {links.map((u) => (
            <li key={u}>
              <a href={u} target="_blank" rel="noopener noreferrer">
                {u}
              </a>
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p className="small err" role="alert">
          {failed}
        </p>
      )}
    </div>
  );
}
