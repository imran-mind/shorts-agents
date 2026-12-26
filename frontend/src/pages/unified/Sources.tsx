// E47 S47.2 (#168): up to 3 sources. The server reads each one into text; only text and link are kept.
import { useRef, useState } from "react";
import type { PostSource } from "@contract";
import { post, postImage } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";

const MAX = 3;

export function Sources({ sources, onAdd, onRemove }: { sources: PostSource[]; onAdd: (s: PostSource) => void; onRemove: (at: number) => void }) {
  const [link, setLink] = useState<"youtube" | "article" | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const full = sources.length >= MAX;

  const read = async (get: () => Promise<PostSource>) => {
    setError("");
    setReading(true);
    try {
      onAdd(await get());
      setLink(null);
      setUrl("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e)); // what was typed stays
    } finally {
      setReading(false);
    }
  };

  return (
    <div id="c-sources">
      <div className="urowset">
        <Button type="button" disabled={full || reading} onClick={() => (setLink("youtube"), setError(""))}>
          YouTube link
        </Button>
        <Button type="button" disabled={full || reading} onClick={() => (setLink("article"), setError(""))}>
          Article link
        </Button>
        <Button type="button" disabled={full || reading} onClick={() => file.current?.click()}>
          File or photo
        </Button>
        <input
          ref={file}
          id="c-file"
          type="file"
          hidden
          accept=".pdf,.docx,.txt,.md,image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(() => postImage<PostSource>(`/api/app/source/file?name=${encodeURIComponent(f.name)}`, f));
          }}
        />
      </div>
      {link && !full && (
        <form
          className="urowset"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim() && !reading) void read(() => post<PostSource>("/api/app/source", { kind: link, url }));
          }}
        >
          <label className="udd">
            <span>Paste the {link === "youtube" ? "YouTube" : "article"} link</span>
            <input id="c-link" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <Button type="submit" main busy={reading} disabled={!url.trim()}>
            Add
          </Button>
          <Button type="button" onClick={() => (setLink(null), setUrl(""), setError(""))}>
            Cancel
          </Button>
        </form>
      )}
      {reading && (
        <p className="small" role="status">
          Reading…
        </p>
      )}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      {sources.length > 0 && (
        <>
          <ul className="urowset">
            {sources.map((s, i) => (
              <li key={i} className="upill">
                {s.name}
                <button type="button" aria-label={`Remove ${s.name}`} onClick={() => onRemove(i)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <p className="small" id="c-count">
            {full ? "3 of 3 sources added. Remove one to change it." : `${sources.length} of ${MAX} sources added`}
          </p>
        </>
      )}
    </div>
  );
}
