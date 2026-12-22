// E36 (S36.5) → E44: the add / edit form for a post's idea (what it's about, its type, its day). Used on the posts
// list (New post) and on a post's details (Edit). Module level, so the polls never reset what's typed.
import { useState } from "react";
import type { LinkedInPost, LiPostType } from "@contract";
import { ApiFailure, post } from "../../api/client.ts";
import { dayLabel, POST_TYPES } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";

const errText = (e: unknown) => (e instanceof ApiFailure || e instanceof Error ? e.message : String(e));
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

export function IdeaForm({ day, edit, types, onDone, onCancel }: { day: string; edit: LinkedInPost | null; types: LiPostType[]; onDone: (what: "saved" | "deleted") => Promise<void>; onCancel?: () => void }) {
  const [type, setType] = useState<LinkedInPost["type"]>(edit?.type ?? "auto");
  const [about, setAbout] = useState(edit?.about ?? "");
  const [thoughts, setThoughts] = useState(edit?.thoughts ?? "");
  const [when, setWhen] = useState(edit?.day ?? day);
  const [msg, setMsg] = useState("");
  const offered = POST_TYPES.filter(([id]) => types.includes(id) || id === edit?.type);
  const save = async () => {
    setMsg("");
    try {
      if (edit) await post("/api/linkedin/posts/edit", { id: edit.id, day: when, type, about, thoughts });
      else await post("/api/linkedin/posts", { day: when, type, about, thoughts });
      await onDone("saved");
    } catch (e) {
      setMsg(errText(e));
    }
  };
  return (
    <form
      className="liform"
      id="li-idea"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2>{edit ? `Edit the post for ${dayLabel(edit.day)}` : `Add a post for ${dayLabel(isDay(when) ? when : day)}`}</h2>
      <label>
        Post type
        <select id="li-idea-type" value={type} onChange={(e) => setType(e.target.value as LinkedInPost["type"])}>
          {offered.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          <option value="auto">Let AI choose</option>
        </select>
      </label>
      <label>
        What's it about?
        <input id="li-idea-about" value={about} maxLength={300} placeholder="Why we moved our video pipeline to one VM" onChange={(e) => setAbout(e.target.value)} />
      </label>
      <label>
        Your thoughts (optional)
        <textarea id="li-idea-thoughts" rows={4} maxLength={2000} value={thoughts} placeholder="What happened, what you learned, a number that surprised you…" onChange={(e) => setThoughts(e.target.value)} />
      </label>
      {edit?.status !== "posted" && (
        <label>
          Day
          <input id="li-idea-day" type="date" value={when} onChange={(e) => setWhen(e.target.value || when)} />
        </label>
      )}
      {msg && (
        <p className="small err" role="alert" id="li-idea-msg">
          {msg}
        </p>
      )}
      <div className="bar">
        <Button main id="li-idea-save" type="submit" disabled={about.trim().length < 3} action={save}>
          {edit ? "Save" : "Save idea"}
        </Button>
        {edit?.status === "idea" && (
          <Button
            id="li-idea-draft"
            disabled={about.trim().length < 3}
            action={async () => {
              setMsg("");
              try {
                await post("/api/linkedin/posts/edit", { id: edit.id, day: when, type, about, thoughts });
                await post("/api/linkedin/posts/draft", { id: edit.id });
                await onDone("saved");
              } catch (e) {
                setMsg(errText(e));
              }
            }}
          >
            Draft it now
          </Button>
        )}
        {edit && (
          <Button
            id="li-idea-delete"
            action={async () => {
              if (!confirm("Delete this post?")) return;
              await post("/api/linkedin/posts/delete", { id: edit.id });
              await onDone("deleted");
            }}
          >
            Delete
          </Button>
        )}
        {onCancel && (
          <button type="button" id="li-idea-cancel" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
