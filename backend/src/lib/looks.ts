// E42 (issue #108): the AI faceless story's looks, and the words each look adds to every picture prompt (no imports).

/** The scene style of the AI Faceless Story template (config/templates.yml): its name on runs, posted videos and the Remotion theme. */
export const FACELESS = "ai_faceless_story";

export const VISUAL_STYLE_IDS = ["dark_tech", "pixar_3d", "anime", "comic_noir"] as const;
export type VisualStyle = (typeof VISUAL_STYLE_IDS)[number];
/** The looks the dashboard offers (video.visualStyle). */
export const VISUAL_LOOKS = [
  { id: "dark_tech", label: "Dark Tech" },
  { id: "pixar_3d", label: "3D Pixar" },
  { id: "anime", label: "Anime" },
  { id: "comic_noir", label: "Comic Book" },
] as const satisfies readonly { id: VisualStyle; label: string }[];

/** Added to the end of every image prompt, so the 12 images look like one film. */
export const VISUAL_STYLE_PROMPTS: Record<VisualStyle, string> = {
  dark_tech: "cinematic futuristic tech aesthetic, deep navy and electric cyan lighting, ultra-detailed, 8k, no text, no watermark",
  pixar_3d: "3D Pixar animated film style, expressive lighting, vibrant colors, octane render, soft depth of field, no text, no watermark",
  anime: "high-budget modern anime film still, Makoto Shinkai lighting, crisp linework, dramatic atmosphere, no text, no watermark",
  comic_noir: "bold graphic novel illustration, dramatic ink shadows, vibrant halftone accents, dynamic angle, no text, no watermark",
};

/** Images per video: the cost target is about $0.06. */
export const MAX_IMAGES = 12;

/** MOCK_IMAGE_GEN=true: placeholder images, no call, $0. */
export const mockImages = (env: Record<string, string | undefined>) => /^(1|true|yes)$/i.test(env.MOCK_IMAGE_GEN?.trim() ?? "");
