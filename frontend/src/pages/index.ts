// Every page, by route id. A page gets the route's query params (e.g. /dashboard/drafts?ep=e04).
import type { FC } from "react";
import type { PageId } from "../app/router.ts";
import { AdminPage } from "./admin/AdminPage.tsx";
import { AnalyticsPage } from "./analytics/AnalyticsPage.tsx";
import { CommentsPage } from "./comments/CommentsPage.tsx";
import { CreatePage } from "./create/CreatePage.tsx";
import { DraftsPage } from "./drafts/DraftsPage.tsx";
import { HomePage } from "./home/HomePage.tsx";
import { SetupPage as LinkedInSetupPage } from "./linkedin/SetupPage.tsx";
import { ProfilePage as LinkedInProfilePage } from "./linkedin/ProfilePage.tsx";
import { RhythmPage } from "./linkedin/RhythmPage.tsx";
import { DraftsPage as LiDraftsPage } from "./linkedin/DraftsPage.tsx";
import { ReviewPage } from "./linkedin/ReviewPage.tsx";
import { HandoffPage } from "./linkedin/HandoffPage.tsx";
import { CalendarPage } from "./linkedin/CalendarPage.tsx";
import { GuidePage } from "./guide/GuidePage.tsx";
import { StudioPage } from "./studio/StudioPage.tsx";
import { ProfilePage } from "./profile/ProfilePage.tsx";
import { RunsPage } from "./runs/RunsPage.tsx";
import { SetupPage } from "./setup/SetupPage.tsx";

export interface PageProps {
  params: URLSearchParams;
}

export const PAGE_COMPONENTS: Record<PageId, FC<PageProps>> = {
  home: HomePage,
  profile: ProfilePage,
  setup: SetupPage,
  create: CreatePage,
  runs: RunsPage,
  drafts: DraftsPage,
  analytics: AnalyticsPage,
  comments: CommentsPage,
  guide: GuidePage,
  studio: StudioPage,
  admin: AdminPage,
  // E36: the LinkedIn workspace
  "li-setup": LinkedInSetupPage,
  "li-calendar": CalendarPage,
  "li-drafts": LiDraftsPage,
  "li-profile": LinkedInProfilePage,
  "li-rhythm": RhythmPage,
  "li-review": ReviewPage,
  "li-handoff": HandoffPage,
};
