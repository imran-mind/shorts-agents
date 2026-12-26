// E45 S45.4 (#158): which steps each path has, and each step's address (?set=<id>&step=<step>).
import type { IdeaMode, PostKind } from "@contract";

export const STEPS = { share: "Share", plan: "Plan", story: "Story", write: "Write", check: "Check", time: "Time", done: "Done" } as const;
export type StepId = keyof typeof STEPS;

/** A week with no video has no Story. Before the kinds are chosen it is still shown. */
export function stepsFor(mode: IdeaMode, kinds: readonly PostKind[]): StepId[] {
  if (mode === "video") return ["share", "story", "check", "time", "done"];
  if (mode === "one") return ["share", "check", "time", "done"];
  if (mode === "write") return ["share", "write", "time", "done"];
  const video = !kinds.length || kinds.includes("video"); // "short" is a short text post
  return ["share", "plan", ...(video ? (["story"] as const) : []), "check", "time", "done"];
}

/** The step the address names, if this path has it; else the first one. */
export const stepFrom = (steps: StepId[], asked: string | null): StepId => steps.find((s) => s === asked) ?? steps[0]!;

/** Finished steps can be pressed to go back; nothing can on Done. */
export const canPress = (steps: StepId[], current: StepId, step: StepId): boolean => current !== "done" && steps.indexOf(step) < steps.indexOf(current);
