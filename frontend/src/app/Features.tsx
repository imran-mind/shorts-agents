// E21: the feature config (GET /api/config/public), loaded once after sign-in. Until it arrives no page renders (the
// top progress bar shows), so a hidden section never flashes on screen. useFeatures() gives visible() and the blocks.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { PublicFeatures, SectionId } from "@contract";
import { get } from "../api/client.ts";
import { OPEN, visible as isVisible } from "../lib/features.ts";

interface Ctx {
  f: PublicFeatures;
  visible(id: SectionId): boolean;
}

const FeaturesContext = createContext<Ctx>({ f: OPEN, visible: () => true });

export function FeaturesProvider({ children }: { children: ReactNode }) {
  const [f, setF] = useState<PublicFeatures | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = (tries: number) =>
      get<PublicFeatures>("/api/config/public")
        .then((x) => alive && setF(x))
        .catch(() => {
          if (!alive) return;
          if (tries > 0) setTimeout(() => load(tries - 1), 1500);
          else setFailed(true);
        });
    load(3);
    return () => {
      alive = false;
    };
  }, []);
  if (!f)
    return failed ? (
      <p className="small err" id="features-failed" role="alert">The dashboard couldn't load its settings. Reload the page in a moment.</p>
    ) : (
      <div className="progress" id="features-loading" role="progressbar" aria-label="Loading">
        <i />
      </div>
    );
  return <FeaturesContext.Provider value={{ f, visible: (id) => isVisible(f, id) }}>{children}</FeaturesContext.Provider>;
}

export const useFeatures = () => useContext(FeaturesContext);

/** Renders its children only when the config shows the section. */
export function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  return useFeatures().visible(id) ? <>{children}</> : null;
}
