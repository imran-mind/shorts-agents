// E38 (issue #89): the 3D Gadget Showcase's input on Create: the gadget (required), product images (1–5,
// recommended: front, back, side), a focus and an audience. Images upload one by one as they're picked
// (POST /api/gadget/image); only their ids go with Generate. Module level, so the state poll never remounts it.
import { useState } from "react";
import type { GadgetBody, GadgetImageResult } from "@contract";
import { postImage } from "../../api/client.ts";

export const GADGET_TEMPLATE = "gadget-3d-showcase";
const MAX_IMAGES = 5;

export interface GadgetDraft {
  name: string;
  focus: string;
  audience: string;
  images: { id: string; name: string }[];
}
export const emptyGadget = (): GadgetDraft => ({ name: "", focus: "", audience: "", images: [] });

/** The body for /api/generate, or null while the gadget's name is missing. */
export function gadgetBody(g: GadgetDraft): GadgetBody | null {
  const name = g.name.trim();
  if (name.length < 2) return null;
  return {
    name,
    ...(g.focus.trim() ? { focus: g.focus.trim() } : {}),
    ...(g.audience.trim() ? { audience: g.audience.trim() } : {}),
    ...(g.images.length ? { images: g.images.map((i) => i.id) } : {}),
  };
}

export function GadgetFields({ value, onChange }: { value: GadgetDraft; onChange(g: GadgetDraft): void }) {
  const [msg, setMsg] = useState<{ text: string; cls: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const set = (k: "name" | "focus" | "audience", v: string) => onChange({ ...value, [k]: v });
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    setMsg(null);
    let images = value.images;
    try {
      for (const f of [...files].slice(0, MAX_IMAGES - images.length)) {
        const r = await postImage<GadgetImageResult>("/api/gadget/image", f);
        images = [...images, { id: r.id, name: f.name }];
        onChange({ ...value, images });
      }
    } catch (x) {
      setMsg({ text: (x as Error).message, cls: "err" });
    } finally {
      setUploading(false);
    }
  };
  return (
    <fieldset className="gadget" id="gen-gadget">
      <legend className="small">Your gadget (3D Gadget Showcase)</legend>
      <label htmlFor="gen-gadget-name" className="small">Gadget name or model (required)</label>
      <input id="gen-gadget-name" maxLength={80} placeholder="e.g. Pixel 11 Pro, MacBook Air M5, Galaxy Buds 4" value={value.name} onChange={(e) => set("name", e.target.value)} />
      <div className="gadget-row">
        <div>
          <label htmlFor="gen-gadget-focus" className="small">Focus (optional)</label>
          <input id="gen-gadget-focus" maxLength={80} placeholder="camera, battery, gaming" value={value.focus} onChange={(e) => set("focus", e.target.value)} />
        </div>
        <div>
          <label htmlFor="gen-gadget-audience" className="small">For whom (optional)</label>
          <input id="gen-gadget-audience" maxLength={120} placeholder="students, creators, gamers" value={value.audience} onChange={(e) => set("audience", e.target.value)} />
        </div>
      </div>
      <label htmlFor="gen-gadget-images" className="small">Product images (recommended, up to {MAX_IMAGES}: front, back, side; PNG with a clean background looks best)</label>
      <input id="gen-gadget-images" type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={uploading || value.images.length >= MAX_IMAGES} onChange={(e) => void add(e.target.files).then(() => (e.target.value = ""))} />
      {value.images.length > 0 && (
        <ul className="small gadget-imgs" id="gen-gadget-list">
          {value.images.map((img) => (
            <li key={img.id}>
              {img.name}{" "}
              <button type="button" aria-label={`Remove ${img.name}`} onClick={() => onChange({ ...value, images: value.images.filter((x) => x.id !== img.id) })}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <p className="small">
        {uploading ? "Uploading…" : "Use your own photos or the maker's official press images. Without images the video shows a clean drawn product."}
      </p>
      {msg && <p className={`small ${msg.cls}`} role="status">{msg.text}</p>}
    </fieldset>
  );
}
