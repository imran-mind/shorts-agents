// The scene library's props schemas: the scene planner's output is validated against these, and the
// video package (video/src/scenes) imports the types. Keep the two in sync.
import { z } from "zod";

/** Simple line icons drawn in video/src/scenes/icons.tsx. No brand logos. */
export const ICONS = [
  "server", "database", "phone", "laptop", "lock", "key", "bug", "cloud", "user", "users",
  "clock", "check", "cross", "warning", "code", "file", "globe", "bolt", "mail", "cart",
  "gear", "search", "chart", "shield", "terminal", "money", "box", "arrow",
] as const;
export type IconName = (typeof ICONS)[number];

export const MOODS = ["curious", "upbeat", "calm", "tense"] as const;
export type Mood = (typeof MOODS)[number];

const text = (max: number) => z.string().min(1).max(max);
const icon = z.enum(ICONS);
const side = z.object({ label: text(18), icon, note: text(40) });

/** Props per scene type. What appears from the first frame, and what the cue word triggers. */
export const sceneProps = {
  /** A short statement, big. Cue: the subtitle slides in. */
  BigText: z.object({ text: text(40), sub: text(60).optional() }),
  /** One big icon with a label. Cue: the badge pops on. */
  IconPop: z.object({ icon, label: text(30), badge: text(12).optional() }),
  /** Two things side by side. Cue: the winner lights up, the other dims (or neither for "none"). */
  Compare: z.object({ left: side, right: side, winner: z.enum(["left", "right", "none"]) }),
  /** A number. Cue: it counts from `from` to `to`. */
  NumberCounter: z.object({
    from: z.number(), to: z.number(), prefix: text(4).optional(), suffix: text(8).optional(), label: text(40),
  }),
  /** 2–4 steps top to bottom. Cue: they light up one after another. */
  Steps: z.object({ steps: z.array(text(24)).min(2).max(4) }),
  /** A code window (≤ 8 lines, ≤ 34 characters each). Cue: the highlighted line glows and the verdict shows. */
  CodeBlock: z.object({
    title: text(24),
    code: z.array(z.string().max(34)).min(1).max(8),
    highlight: z.int().min(0).max(7),
    verdict: z.enum(["good", "bad", "none"]),
  }),
  /** A question with a big "?". Cue: the "?" shakes. */
  QuestionCard: z.object({ question: text(70) }),
  /** Older episodes' last line: text with a loop arrow. Cue: the arrow spins. New plans end on Takeaway. */
  LoopEnd: z.object({ text: text(50) }),
  /** The last line: the lesson, with a check mark. Cue: the check draws itself (S3.7). */
  Takeaway: z.object({ text: text(50) }),
};

export type SceneName = keyof typeof sceneProps;
export const SCENE_NAMES = Object.keys(sceneProps) as SceneName[];
export type PropsOf<N extends SceneName> = z.infer<(typeof sceneProps)[N]>;

const entry = <N extends SceneName>(scene: N) =>
  z.object({
    line: z.int().min(0),
    scene: z.literal(scene),
    /** A word from the line; the scene's payoff starts when the voice says it. */
    cueWord: z.string().min(1),
    props: sceneProps[scene],
  });

export const sceneEntrySchema = z.discriminatedUnion("scene", [
  entry("BigText"), entry("IconPop"), entry("Compare"), entry("NumberCounter"),
  entry("Steps"), entry("CodeBlock"), entry("QuestionCard"), entry("LoopEnd"), entry("Takeaway"),
]);
export type SceneEntry = z.infer<typeof sceneEntrySchema>;

export const scenePlanSchema = z.object({
  mood: z.enum(MOODS),
  scenes: z.array(sceneEntrySchema),
});
export type ScenePlan = z.infer<typeof scenePlanSchema>;
