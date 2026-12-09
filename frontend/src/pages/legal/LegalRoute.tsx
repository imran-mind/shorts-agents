// E20: /privacy and /terms, public, on the brand background.
import { useEffect, type ReactNode } from "react";
import type { LegalPageId } from "../../lib/legal.ts";
import { SiteFrame } from "../landing/SiteParts.tsx";
import { LegalPage } from "./LegalPage.tsx";

export default function LegalRoute({ which }: { which: LegalPageId }): ReactNode {
  useEffect(() => {
    document.title = `${which === "privacy" ? "Privacy policy" : "Terms"} · Let's Go Social`;
  }, [which]);
  return (
    <SiteFrame>
      <LegalPage which={which} />
    </SiteFrame>
  );
}
