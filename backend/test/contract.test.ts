// The API contract (src/api/types.ts) matches what the backend really sends and accepts.
// Mostly compile-time: `npx tsc --noEmit` fails when a route's data drifts from the contract.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { dashboardState } from "../src/api/state.ts";
import type { draftsMonth } from "../src/api/drafts.ts";
import type { ProfileInput, ScheduleInput, SettingsInput } from "../src/lib/settings.ts";
import type { Idea as StoredIdea, ReplyDrafts } from "../src/lib/schemas.ts";
import { SECRET_NAMES } from "../src/api/state.ts";
import type * as Api from "../src/api/types.ts";
import { DASHBOARD_HEADER } from "../src/api/types.ts";

type State = Omit<ReturnType<typeof dashboardState>, "run"> & { run: Api.RunView | null; job: Api.Job | null; last: Api.AppState["last"]; waiting: Api.Waiting | null; dailyVideos: Api.AppState["dailyVideos"]; youtube: Api.AppState["youtube"] };
/** Compiles only when A can be used where B is expected. */
const fits = <A extends B, B>() => true;

test("contract: the state, drafts and stored records fit the types the frontend reads", () => {
  assert.ok(fits<State, Api.AppState>());
  assert.ok(fits<ReturnType<typeof draftsMonth>, Api.DraftsMonth>());
  assert.ok(fits<StoredIdea, Api.Idea>());
  assert.ok(fits<ReplyDrafts[number], Api.ReplyDraft>());
});

test("contract: what the frontend sends is what the server validates", () => {
  assert.ok(fits<SettingsInput, Api.SettingsBody>());
  assert.ok(fits<ScheduleInput, Api.ScheduleBody>());
  assert.ok(fits<ProfileInput, Api.ProfileBody>());
  assert.ok(fits<Api.ProfileBody, ProfileInput>());
});

test("contract: secret names and the dashboard header", () => {
  const names: readonly Api.SecretName[] = SECRET_NAMES;
  assert.equal(names.length, 11); // E18: + FISH_AUDIO_API_KEY, SARVAM_API_KEY; E21: + GEMINI_API_KEY
  assert.equal(DASHBOARD_HEADER, "x-shorts-dashboard");
});
