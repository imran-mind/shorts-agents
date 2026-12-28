// E58 S58.3: the photos added in Settings, as a choice for a photo post.
import { useEffect, useState } from "react";
import type { BrandItem } from "@contract";
import { get } from "../../api/client.ts";

export function SavedPhotos({ onPick }: { onPick: (id: string) => void }) {
  const [photos, setPhotos] = useState<BrandItem[]>([]);
  useEffect(() => void get<{ items: BrandItem[] }>("/api/app/brand").then((r) => setPhotos(r.items.filter((i) => i.kind === "photo")), () => undefined), []);
  if (!photos.length) return null;
  return (
    <select aria-label="Use a saved photo" value="" onChange={(e) => e.target.value && onPick(e.target.value)}>
      <option value="">Use a saved photo</option>
      {photos.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}
