// E58 S58.3 (#243): help us know you better. Suggestions are used only when you say yes.
import { useEffect, useState } from "react";
import type { BrandItem, BrandSuggestion } from "@contract";
import { get, post, postImage, postPdf } from "../../../api/client.ts";

const KIND: Record<BrandItem["kind"], string> = { pdf: "LinkedIn PDF", website: "Website", logo: "Logo", photo: "Photo" };

export function AddedFiles({ onAccept }: { onAccept: (s: { topics: string[]; audience: string }) => void }) {
  const [items, setItems] = useState<BrandItem[]>([]);
  const [offer, setOffer] = useState<BrandSuggestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [site, setSite] = useState(false);
  useEffect(() => void get<{ items: BrandItem[] }>("/api/app/brand").then((r) => setItems(r.items), () => undefined), []);
  const run = async (work: () => Promise<{ items: BrandItem[] } | BrandSuggestion>) => {
    setBusy(true);
    setError("");
    try {
      const got = await work();
      setItems(got.items);
      if ("topics" in got) setOffer(got);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const file = (label: string, accept: string, send: (f: File) => Promise<{ items: BrandItem[] } | BrandSuggestion>) => (
    <label className="ufile">
      {label}
      <input
        type="file"
        accept={accept}
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(() => send(f));
        }}
      />
    </label>
  );
  const image = (kind: "logo" | "photo") => (f: File) => postImage<{ items: BrandItem[] }>(`/api/app/brand/image?kind=${kind}&name=${encodeURIComponent(f.name)}`, f);
  return (
    <section id="u-added" className="ustack">
      <h3>Add your LinkedIn PDF, website, logo or photos</h3>
      <div className="uacts">
        {file("LinkedIn PDF", "application/pdf", (f) => postPdf<BrandSuggestion>(`/api/app/brand/pdf?name=${encodeURIComponent(f.name)}`, f))}
        <button type="button" aria-expanded={site} onClick={() => setSite(!site)}>
          Website
        </button>
        {file("Logo", "image/png,image/jpeg", image("logo"))}
        {file("Photos", "image/png,image/jpeg", image("photo"))}
      </div>
      {site && (
        <form
          className="urowset"
          onSubmit={(e) => {
            e.preventDefault();
            const url = String(new FormData(e.currentTarget).get("url"));
            void run(() => post<BrandSuggestion>("/api/app/brand/website", { url }));
          }}
        >
          <input name="url" type="url" required aria-label="Your website address" placeholder="https://" />
          <button type="submit" disabled={busy}>
            Read it
          </button>
        </form>
      )}
      {busy && <p role="status">Reading…</p>}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      {offer && (
        <div className="unote" role="status">
          <p>
            We suggest. Topics: <b>{offer.topics.join(", ") || "none"}</b>. For: <b>{offer.audience || "not said"}</b>.
          </p>
          <div className="uacts">
            <button type="button" className="main" onClick={() => (onAccept(offer), setOffer(null))}>
              Use these
            </button>
            <button type="button" onClick={() => setOffer(null)}>
              No thanks
            </button>
          </div>
        </div>
      )}
      <ul className="ulines">
        {items.map((i) => (
          <li key={i.id}>
            <span>
              {KIND[i.kind]}: {i.name}
            </span>
            <button type="button" aria-label={`Remove ${i.name}`} onClick={() => void run(() => post<{ items: BrandItem[] }>("/api/app/brand/remove", { id: i.id }))}>
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
