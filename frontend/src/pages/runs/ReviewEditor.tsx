// E28 (issue #26): the creator reviews the script before the video is made: edit any line, then approve.
// Defined at module level so the 2 s state poll never remounts it (what's typed stays).
import { useState } from "react";
import type { ApiMessage, ReviewBody } from "@contract";
import { post, q } from "../../api/client.ts";
import { approveText, changedLines, linesOf } from "../../lib/safety.ts";
import { Button } from "../../ui/Button.tsx";

export function ReviewEditor({ runId, lines }: { runId: string; lines: string[] }) {
  const [text, setText] = useState(() => lines.join("\n"));
  const [note, setNote] = useState<{ text: string; cls: string } | null>(null);
  const after = linesOf(text);
  const changed = changedLines(lines, after);
  const approve = async () => {
    try {
      const body: ReviewBody = changed ? { lines: after } : {};
      setNote({ text: (await post<ApiMessage>(`/api/review${q({ run: runId })}`, body)).message, cls: "ok" });
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  return (
    <div className="review" id="review">
      <p className="note warn" role="status">
        Your turn: read the script and make it yours. Add your opinion, an example from your life, or fix anything that's off. One line is one scene.
      </p>
      <label htmlFor="review-text" className="small">Script (one line per scene; line 1 is the hook)</label>
      <textarea id="review-text" rows={Math.min(18, Math.max(6, lines.length + 2))} value={text} onChange={(e) => (setText(e.target.value), setNote(null))} />
      <div className="bar" style={{ marginTop: 8 }}>
        <Button main id="review-approve" disabled={!after.length} action={approve}>{approveText(lines, after)}</Button>
        {changed > 0 && (
          <button type="button" id="review-undo" onClick={() => (setText(lines.join("\n")), setNote(null))}>Undo my changes</button>
        )}
        <span className={`small${note ? ` ${note.cls}` : ""}`} id="review-msg" role="status">{note?.text ?? (changed ? "Changed lines are fact-checked again before the video is made." : "")}</span>
      </div>
    </div>
  );
}
