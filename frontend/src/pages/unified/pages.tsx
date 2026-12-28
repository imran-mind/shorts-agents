// E45 (issue #155): the new app's pages.
import type { FC } from "react";
import type { UnifiedId } from "../../lib/unified.ts";
import type { PageProps } from "../index.ts";
import { Accounts } from "./Accounts.tsx";
import { CreateFlow } from "./CreateFlow.tsx";
import { Calendar } from "./Calendar.tsx";
import { Posts } from "./Posts.tsx";
import { Results } from "./Results.tsx";
import { Settings } from "./Settings.tsx";

export const UNIFIED_COMPONENTS: Record<UnifiedId, FC<PageProps>> = {
  create: CreateFlow,
  posts: Posts,
  calendar: Calendar,
  results: Results,
  accounts: Accounts,
  settings: Settings,
};
