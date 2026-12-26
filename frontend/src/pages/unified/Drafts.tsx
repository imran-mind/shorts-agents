// E49 S49.1 + S49.2: the drafts as written, with their three titles. The full Check screen is E50.
import { useEffect, useState } from "react";
import type { AppPost, IdeaSet } from "@contract";
import { get, post } from "../../api/client.ts";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { LoadError, Loading } from "../../ui/states.tsx";

const typeOf = (p: AppPost) => POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];

export function Drafts({ set }: { set: IdeaSet }) {
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    get<{ items: AppPost[] }>("/api/app/posts").then(
      (r) => setPosts(r.items.filter((p) => p.setId === set.id)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => void load(), [set.id]);
  const pick = async (p: AppPost, title: string) => {
    setError("");
    try {
      const saved = await post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, title });
      setPosts((all) => all!.map((x) => (x.id === saved.id ? saved : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  if (!posts) return error ? <LoadError onRetry={() => void load()} /> : <Loading />;
  return (
    <div id="c-drafts">
      <h2>Your drafts</h2>
      {posts.map((p) => (
        <section className="udraft" key={p.id} data-kind={p.kind}>
          <h3>{typeOf(p)}</h3>
          {p.titleOptions.map((t) => (
            <label key={t}>
              <input type="radio" name={`title-${p.id}`} checked={p.title === t} onChange={() => void pick(p, t)} />
              {t}
            </label>
          ))}
          {p.platforms.map(
            (x) =>
              p.text[x] && (
                <div key={x}>
                  <b>{PLATFORMS[x]}</b>
                  <p>{p.text[x]}</p>
                </div>
              ),
          )}
        </section>
      ))}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
