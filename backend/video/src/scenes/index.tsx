// The scene library: scene name -> component. Props schemas live in src/lib/scenes.ts (main package).
import type { SceneEntry, SceneName } from "../../../src/lib/scenes.ts";
import type { Theme } from "../theme.ts";
import { BigText } from "./BigText.tsx";
import { CodeBlock } from "./CodeBlock.tsx";
import { Compare } from "./Compare.tsx";
import { IconPop } from "./IconPop.tsx";
import { LoopEnd } from "./LoopEnd.tsx";
import { NumberCounter } from "./NumberCounter.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { Steps } from "./Steps.tsx";
import { Takeaway } from "./Takeaway.tsx";
import { ProductShot } from "./ProductShot.tsx";
import { SpecGrid } from "./SpecGrid.tsx";
import type { SceneProps } from "./kit.tsx";

export const SCENES: { [N in SceneName]: React.FC<SceneProps<N>> } = {
  BigText, IconPop, Compare, NumberCounter, Steps, CodeBlock, QuestionCard, LoopEnd, Takeaway, ProductShot, SpecGrid,
};

/** Renders one planned scene. */
export const SceneView: React.FC<{ entry: SceneEntry; theme: Theme; cue: number; duration: number }> = ({ entry, theme, cue, duration }) => {
  const Component = SCENES[entry.scene] as React.FC<SceneProps<SceneName>>;
  return <Component props={entry.props} theme={theme} cue={cue} duration={duration} />;
};
