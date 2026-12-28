// E45 (issue #155): the new app's pages. Empty stand-ins until their stories build them.
import type { FC, ReactNode } from "react";
import { useAuth } from "../../app/Auth.tsx";
import { Button } from "../../ui/Button.tsx";
import type { UnifiedId } from "../../lib/unified.ts";
import type { PageProps } from "../index.ts";
import { Accounts } from "./Accounts.tsx";
import { CreateFlow } from "./CreateFlow.tsx";
import { Calendar } from "./Calendar.tsx";
import { Posts } from "./Posts.tsx";
import { Results } from "./Results.tsx";

function Empty({ id, title, children }: { id: UnifiedId; title: string; children?: ReactNode }) {
  return (
    <section className="page band" data-page={id} id={`u-${id}`}>
      <h1>{title}</h1>
      {children}
    </section>
  );
}

/** Phones have no Accounts tab and no sidebar: the Accounts row and Log out live here. */
function Settings() {
  const { me, logout } = useAuth();
  return (
    <Empty id="settings" title="Settings">
      <div className="uphone">
        <a className="urow" id="u-row-accounts" href="/dashboard/accounts">
          Accounts <span aria-hidden="true">›</span>
        </a>
        {me.email && <Button id="u-logout" action={logout}>Log out</Button>}
      </div>
    </Empty>
  );
}

export const UNIFIED_COMPONENTS: Record<UnifiedId, FC<PageProps>> = {
  create: CreateFlow,
  posts: Posts,
  calendar: Calendar,
  results: Results,
  accounts: Accounts,
  settings: Settings,
};
