// Captions: the current phrase of the spoken line, the word being said highlighted. Shown text, never under the art.
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import { hasDevanagari, hasNoSpaces, isRtl, SPRINGS } from "../../src/lib/editing.ts";
import { useLayout } from "./layout.ts";
import { useEdit } from "./motion.ts";
import { isEmphasis } from "./pacing.ts";
import type { Theme } from "./theme.ts";
import { captionAt, lineAt } from "./timeline.ts";
import type { Timing } from "./types.ts";

/** E31: Devanagari glyphs come from Noto (fonts-noto-core in the image); a Latin font first keeps English unchanged. */
const DEVANAGARI_FONTS = "'Noto Sans Devanagari', 'Nirmala UI', Mangal";

export const Captions: React.FC<{ timing: Timing; theme: Theme; cues?: (string | undefined)[] }> = ({ timing, theme, cues }) => {
  const { style } = useEdit();
  return style.pro ? <KineticCaptions timing={timing} theme={theme} cues={cues ?? []} /> : <BoxCaptions timing={timing} theme={theme} />;
};

/** The classic captions: a box with the phrase, the word being said on a colored pill. */
const BoxCaptions: React.FC<{ timing: Timing; theme: Theme }> = ({ timing, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { safe, caption } = useLayout(); // E22: the caption band and sizes of this layout
  const { phrase, active } = captionAt(timing, frame / fps);
  if (!phrase.length) return null;
  const chars = phrase.reduce((n, u) => n + u.shown.length + 1, 0);
  const size = chars <= 28 ? caption.sizes[0] : chars <= 40 ? caption.sizes[1] : caption.sizes[2];
  const said = phrase.map((u) => u.shown).join(" ");
  return (
    <div
      style={{
        position: "absolute",
        top: safe.captionTop,
        height: safe.captionBottom - safe.captionTop,
        left: safe.margin,
        right: safe.margin,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        dir={isRtl(said) ? "rtl" : "ltr"}
        style={{
          overflowWrap: hasNoSpaces(said) ? "anywhere" : "normal",
          background: theme.captionBg,
          color: theme.captionFg,
          borderRadius: 28,
          border: theme.name === "box-world" ? `${theme.borderWidth}px solid ${theme.border}` : "none",
          padding: "18px 26px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "6px 14px",
          fontFamily: theme.font,
          fontSize: size,
          fontWeight: 900,
          lineHeight: 1.15,
          maxWidth: "100%",
          // At most `caption.maxLines` lines: a longer phrase is cut rather than covering the art.
          maxHeight: (size * 1.15 + 6) * caption.maxLines + 36,
          overflow: "hidden",
        }}
      >
        {phrase.map((u, i) => (
          <span
            key={i}
            style={{
              padding: "0 10px",
              borderRadius: 14,
              background: i === active ? theme.hiBg : "transparent",
              color: i === active ? theme.hiFg : theme.captionFg,
              opacity: i <= active || active === -1 ? 1 : 0.55,
            }}
          >
            {u.shown}
          </span>
        ))}
      </div>
    </div>
  );
};

/**
 * E31: kinetic captions. The phrase being said, at most two lines; the word being said pops (a spring) and takes the
 * accent (pill or color, by caption style); numbers, ALL-CAPS words and the line's cue word are emphasized; upcoming
 * words are dimmed or hidden (word by word). A stroke and shadow keep the text readable over any art. Devanagari gets
 * its font and a taller line.
 */
const KineticCaptions: React.FC<{ timing: Timing; theme: Theme; cues: (string | undefined)[] }> = ({ timing, theme, cues }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { safe, caption } = useLayout();
  const { style, captions: cs } = useEdit();
  const t = frame / fps;
  const { phrase, active } = captionAt(timing, t);
  if (!phrase.length) return null;
  const line = lineAt(timing, t);
  const chars = phrase.reduce((n, u) => n + u.shown.length + 1, 0);
  const size = chars <= 28 ? caption.sizes[0] : chars <= 40 ? caption.sizes[1] : caption.sizes[2];
  const deva = phrase.some((u) => hasDevanagari(u.shown));
  const said = phrase.map((u) => u.shown).join(" ");
  const lineHeight = deva || isRtl(said) ? 1.45 : 1.15;
  const stroke = cs.stroke ? "0 6px 0 rgba(0,0,0,0.9), 0 10px 24px rgba(0,0,0,0.45)" : "none";
  const outline = cs.stroke ? { WebkitTextStroke: `${Math.round(size * 0.16)}px #111`, paintOrder: "stroke fill" } : {};
  const unit = phrase[active];
  const pop = unit ? spring({ frame: frame - Math.round(unit.start * fps), fps, config: SPRINGS.pop }) : 0;
  return (
    <div
      style={{
        position: "absolute",
        top: safe.captionTop,
        height: safe.captionBottom - safe.captionTop,
        left: safe.margin,
        right: safe.margin,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        dir={isRtl(said) ? "rtl" : "ltr"}
        style={{
          background: cs.box ? theme.captionBg : "transparent",
          color: cs.box ? theme.captionFg : "#FFFFFF",
          borderRadius: 28,
          border: cs.box && theme.name === "box-world" ? `${theme.borderWidth}px solid ${theme.border}` : "none",
          padding: cs.box ? "18px 26px" : "8px 12px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: "6px 14px",
          fontFamily: deva ? `${theme.font.split(",")[0]}, ${DEVANAGARI_FONTS}, ${theme.font}` : theme.font,
          fontSize: size,
          fontWeight: 900,
          lineHeight,
          maxWidth: "100%",
          maxHeight: (size * lineHeight + 6) * caption.maxLines + 36,
          overflow: "hidden",
          // Devanagari words never break inside a conjunct; English keeps whole words too. Chinese, Japanese and
          // Thai have no spaces, so they may break inside.
          wordBreak: hasNoSpaces(said) ? "normal" : "keep-all",
          overflowWrap: hasNoSpaces(said) ? "anywhere" : "normal",
        }}
      >
        {phrase.map((u, i) => {
          const said = i <= active;
          const now = i === active;
          const strong = style.emphasis && isEmphasis(u.shown, cues[line]);
          const scale = now ? 1 + (cs.pop - 1) * pop : 1;
          const pill = now && cs.active === "pill";
          const color = pill ? theme.hiFg : now || (strong && said) ? (cs.box ? theme.hiBg : theme.accent) : cs.box ? theme.captionFg : "#FFFFFF";
          return (
            <span
              key={i}
              style={{
                display: "inline-block",
                padding: "0 10px",
                borderRadius: 14,
                background: pill ? theme.hiBg : "transparent",
                color: pill ? theme.hiFg : color,
                textShadow: pill ? "none" : stroke,
                ...(pill ? {} : outline),
                transform: scale === 1 ? undefined : `scale(${scale.toFixed(3)})`,
                fontSize: strong ? "1.08em" : undefined,
                opacity: said || active === -1 ? 1 : cs.upcoming === "hide" ? 0 : 0.55,
              }}
            >
              {u.shown}
            </span>
          );
        })}
      </div>
    </div>
  );
};
