// Every page, by route id. A page gets the route's query params (e.g. /dashboard/drafts?ep=e04).
import type { FC } from "react";
import type { PageId } from "../app/router.ts";
import { Owner } from "./unified/Owner.tsx";
import { AdminPage } from "./admin/AdminPage.tsx";
import { AnalyticsPage } from "./analytics/AnalyticsPage.tsx";
import { CreatePage } from "./create/CreatePage.tsx";
import { DraftsPage } from "./drafts/DraftsPage.tsx";
import { HomePage } from "./home/HomePage.tsx";
import { SetupPage as LinkedInSetupPage } from "./linkedin/SetupPage.tsx";
import { ProfilePage as LinkedInProfilePage } from "./linkedin/ProfilePage.tsx";
import { RhythmPage } from "./linkedin/RhythmPage.tsx";
import { DraftsPage as LiDraftsPage } from "./linkedin/DraftsPage.tsx";
import { ReviewPage } from "./linkedin/ReviewPage.tsx";
import { HandoffPage } from "./linkedin/HandoffPage.tsx";
import { PostsPage } from "./linkedin/PostsPage.tsx";
import { PostPage } from "./linkedin/PostPage.tsx";
import { GuidePage } from "./guide/GuidePage.tsx";
import { StudioPage } from "./studio/StudioPage.tsx";
import { ProfilePage } from "./profile/ProfilePage.tsx";
import { RunsPage } from "./runs/RunsPage.tsx";
import { SetupPage } from "./setup/SetupPage.tsx";

export interface PageProps {
  params: URLSearchParams;
}

import { WelcomePage } from "./unified/WelcomePage.tsx";
import { PartsPage } from "./unified/PartsPage.tsx";
import { UNIFIED_COMPONENTS } from "./unified/pages.tsx";

export const PAGE_COMPONENTS: Record<PageId, FC<PageProps>> = {
  home: HomePage,
  profile: ProfilePage,
  setup: SetupPage,
  create: CreatePage,
  runs: RunsPage,
  drafts: DraftsPage,
  analytics: AnalyticsPage,
  guide: GuidePage,
  studio: StudioPage,
  admin: AdminPage,
  // E36: the LinkedIn workspace
  "li-setup": LinkedInSetupPage,
  "li-calendar": PostsPage,
  "li-post": PostPage,
  "li-drafts": LiDraftsPage,
  "li-profile": LinkedInProfilePage,
  "li-rhythm": RhythmPage,
  "li-review": ReviewPage,
  "li-handoff": HandoffPage,
  // E45: the new app's pages ("create" is swapped in by App while the flag is on)
  posts: UNIFIED_COMPONENTS.posts,
  calendar: UNIFIED_COMPONENTS.calendar,
  results: UNIFIED_COMPONENTS.results,
  accounts: UNIFIED_COMPONENTS.accounts,
  settings: UNIFIED_COMPONENTS.settings,
  parts: PartsPage,
  owner: Owner,
  welcome: WelcomePage,
};
