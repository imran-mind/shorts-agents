// Every page, by route id. A page gets the route's query params (e.g. #/drafts?ep=e04).
import { createElement, type FC } from "react";
import type { PageId } from "../app/router.ts";
import { Placeholder } from "./Placeholder.tsx";
import { CreatePage } from "./create/CreatePage.tsx";
import { RunsPage } from "./runs/RunsPage.tsx";
import { ProfilePage } from "./profile/ProfilePage.tsx";
import { SetupPage } from "./setup/SetupPage.tsx";

export interface PageProps {
  params: URLSearchParams;
}
const todo = (page: PageId): FC<PageProps> => () => createElement(Placeholder, { page });

export const PAGE_COMPONENTS: Record<PageId, FC<PageProps>> = {
  profile: ProfilePage,
  setup: SetupPage,
  create: CreatePage,
  runs: RunsPage,
  drafts: todo("drafts"),
  analytics: todo("analytics"),
  comments: todo("comments"),
};
