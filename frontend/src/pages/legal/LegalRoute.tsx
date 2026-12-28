// E20: /privacy and /terms, public, on the brand background. S46.5: while the new app is on they show the new
// text, and /delete-data exists.
import { useEffect, type ReactNode } from "react";
import type { LegalPageId } from "../../lib/legal.ts";
import { navigate } from "../../app/router.ts";
import { SiteFrame } from "../landing/SiteParts.tsx";
import { useNewSite } from "../landing/useNewSite.ts";
import { LegalPage } from "./LegalPage.tsx";
import { NewLegalPage } from "./NewLegalPage.tsx";

const TITLES: Record<LegalPageId, string> = { privacy: "Privacy policy", terms: "Terms", "delete-data": "Delete your data" };

export default function LegalRoute({ which }: { which: LegalPageId }): ReactNode {
  const site = useNewSite();
  useEffect(() => {
    document.title = `${TITLES[which]} · Let's Go Social`;
  }, [which]);
  const gone = site === null && which === "delete-data";
  useEffect(() => {
    if (gone) navigate("/", true);
  }, [gone]);
  if (site === undefined || gone) return null;
  return (
    <SiteFrame isNew={!!site}>
      {site ? <NewLegalPage which={which} /> : which !== "delete-data" && <LegalPage which={which} />}
    </SiteFrame>
  );
}
