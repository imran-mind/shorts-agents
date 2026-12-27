// E51 S51.8 (#201): "Write your post": the user's own words go out letter for letter. No AI, no chat.
import { useEffect, useState } from "react";
import type { AppPost, IdeaSet } from "@contract";
import { API, get, post, postImage } from "../../api/client.ts";
import { xLength, postedText } from "../../lib/preview.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { Button } from "../../ui/Button.tsx";
import { savePost } from "./savepost.ts";

const OFFERED = ["linkedin", "instagram", "x"] as const;

export function WriteOwn({ set, onTime }: { set: IdeaSet; onTime: () => void }) {
  const [saved, setSaved] = useState<AppPost | null>(null);
  const [text, setText] = useState(set.idea);
  const [title, setTitle] = useState("");
  const [own, setOwn] = useState(false);
  const [platforms, setPlatforms] = useState<AppPost["platforms"]>(["linkedin", "x"]);
  const [error, setError] = useState("");

  // Back from the Time screen: what was written is still there.
  useEffect(() => {
    void get<{ items: AppPost[] }>("/api/app/posts").then(
      (r) => {
        const p = r.items.find((x) => x.setId === set.id && x.kind === "text");
        if (!p) return;
        setSaved(p);
        setText(p.text.linkedin ?? p.text.x ?? p.text.instagram ?? set.idea);
        setTitle(p.title);
        setOwn(!!p.title);
        setPlatforms(p.platforms);
      },
      () => undefined,
    );
  }, [set.id]);

  const words = () => ({ title: own ? title : "", platforms, text: Object.fromEntries(OFFERED.map((x) => [x, text])) });
  const ensure = async () => {
    if (saved) return savePost(saved, words, setSaved);
    const made = await post<AppPost>("/api/app/posts", { kind: "text", setId: set.id, ...words() });
    setSaved(made);
    return made;
  };
  const run = async (what: () => Promise<unknown>) => {
    setError("");
    try {
      await what();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const tooLong = platforms.includes("x") && xLength(postedText({ kind: "text", title: own ? title : "", text: { x: text } }, "x")) > 280;
  const ready = !!text.trim() && platforms.length > 0 && !tooLong;

  return (
    <div id="c-own">
      <h2>Write your post</h2>
      <p className="small">Your own words. We do not change them.</p>
      <label className="uedit">
        Your post
        <textarea rows={8} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {platforms.includes("x") && (
        <p className="small" role="status">
          {xLength(postedText({ kind: "text", title: own ? title : "", text: { x: text } }, "x"))} of 280 characters{tooLong && ". Too long for X. Please make it shorter."}
        </p>
      )}
      <fieldset className="uchoices">
        <legend>Where will this post go?</legend>
        {OFFERED.map((x) => (
          <label key={x}>
            <input type="checkbox" checked={platforms.includes(x)} onChange={(e) => setPlatforms(OFFERED.filter((y) => (y === x ? e.target.checked : platforms.includes(y))))} />
            {PLATFORMS[x]}
          </label>
        ))}
      </fieldset>
      <fieldset className="uchoices">
        <legend>Pick a title, or keep only your words.</legend>
        <label>
          <input type="radio" name="own-title" checked={!own} onChange={() => setOwn(false)} />
          No title, only my words
        </label>
        <label>
          <input type="radio" name="own-title" checked={own} onChange={() => setOwn(true)} />
          My title
        </label>
        {own && <input aria-label="Your title" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />}
      </fieldset>
      {saved?.photo ? (
        <p>
          <img src={`${API}/api/app/card?post=${encodeURIComponent(saved.id)}&v=${saved.version}`} alt="Your photo" width={162} height={203} />{" "}
          <Button action={() => run(() => savePost(saved, () => ({ photo: null }), setSaved))}>Remove the photo</Button>
        </p>
      ) : (
        <label className="ufile">
          Add a photo
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f)
                void run(async () => {
                  const p = await ensure();
                  setSaved(await postImage<AppPost>(`/api/app/card/photo?post=${encodeURIComponent(p.id)}&version=${p.version}`, f));
                });
            }}
          />
        </label>
      )}
      <p className="small">Without one, Instagram gets your first line on a picture.</p>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      <Button
        main
        disabled={!ready}
        action={() =>
          run(async () => {
            const p = await ensure();
            await savePost(p, () => ({ approved: true }), setSaved);
            onTime();
          })
        }
      >
        Pick time
      </Button>
    </div>
  );
}
