// E49 S49.1 + S49.2: the drafts as written, with their three titles. The full Check screen is E50.
import { useEffect, useState } from "react";
import type { AppPost, IdeaSet } from "@contract";
import { API, get, post, postImage } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { LoadError, Loading } from "../../ui/states.tsx";

const typeOf = (p: AppPost) => POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];

/** The very picture that gets posted; a new title, look or photo draws it again. */
function Picture({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [broken, setBroken] = useState(0);
  const [tries, setTries] = useState(0);
  const [error, setError] = useState("");
  const src = `${API}/api/app/card?post=${encodeURIComponent(p.id)}&v=${p.version}-${tries}`;
  const change = async (what: () => Promise<AppPost>) => {
    setError("");
    try {
      onSaved(await what());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="upicture">
      {(p.kind === "text" || p.kind === "short") && <p className="small">Instagram needs a picture, so your first line goes on one.</p>}
      {broken === p.version + tries ? (
        <p className="small err" role="alert">
          We could not make the picture. Your words are kept.{" "}
          <Button onClick={() => setTries(tries + 1)}>Try again</Button>
        </p>
      ) : (
        <img src={src} alt={`Picture: ${p.title}`} width={270} height={338} onError={() => setBroken(p.version + tries)} />
      )}
      <div className="urowset">
        <Button action={() => change(() => post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, look: ((p.look ?? 0) + 1) % 3, photo: null }))}>New picture</Button>
        <label className="ufile">
          Use my own photo
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void change(() => postImage<AppPost>(`/api/app/card/photo?post=${encodeURIComponent(p.id)}&version=${p.version}`, f));
            }}
          />
        </label>
      </div>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Drafts({ set }: { set: IdeaSet }) {
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    get<{ items: AppPost[] }>("/api/app/posts").then(
      (r) => setPosts(r.items.filter((p) => p.setId === set.id)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => void load(), [set.id]);
  const saved = (p: AppPost) => setPosts((all) => all!.map((x) => (x.id === p.id ? p : x)));
  const pick = async (p: AppPost, title: string) => {
    setError("");
    try {
      saved(await post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, title }));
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
          {(p.kind === "image" || ((p.kind === "text" || p.kind === "short") && p.platforms.includes("instagram"))) && <Picture post={p} onSaved={saved} />}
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
