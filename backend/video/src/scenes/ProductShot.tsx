// E38 (issue #89), 3D Gadget Showcase: the product turning in 2.5D on a studio floor. The product (the creator's image,
// or a drawn silhouette of its kind) sits on a CSS-3D plane with thickness, perspective, a reflection floor, a soft
// shadow and a spotlight; the camera path depends on the angle (hero turntable, orbit, push-in, side) with eased
// motion. Cue: the spec call-out draws a leader line to the part of the product it is about, and its label pops on
// (a number counts up). Reel (9:16): the product is centered and large, the label below it. Desktop (16:9): the
// product sits left of center with room for the label on the right. Everything stays inside the art area (above
// the captions), so a call-out never covers them.
import { Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { PropsOf } from "../../../src/lib/scenes.ts";
import { useLayout } from "../layout.ts";
import type { Theme } from "../theme.ts";
import { ArtArea, useCue, type SceneProps } from "./kit.tsx";
import { formatCount } from "./NumberCounter.tsx";

type Kind = PropsOf<"ProductShot">["kind"];
type Area = NonNullable<PropsOf<"ProductShot">["callout"]>["area"];

/** Width ÷ height of each kind's box (an image is fitted inside it). */
const ASPECT: Record<Kind, number> = { phone: 0.49, laptop: 1.55, earbuds: 1.1, watch: 0.8, tablet: 0.74, other: 1 };
/** Where on the product each area is, as a fraction of its box (no vision model in the 2.5D tier). */
const ANCHOR: Record<Area, [number, number]> = {
  camera: [0.28, 0.14], display: [0.5, 0.42], battery: [0.5, 0.62], chip: [0.5, 0.5], body: [0.92, 0.5], ports: [0.5, 0.97], audio: [0.5, 0.9], other: [0.5, 0.5],
};
/** A small glyph for each area on the call-out label (drawn, no emoji font needed). */
const GLYPH: Record<Area, string> = { camera: "◉", display: "▭", battery: "▮", chip: "▦", body: "◆", ports: "⌁", audio: "♪", other: "●" };

const ease = Easing.inOut(Easing.cubic);

/** The camera move of a shot over its scene: rotation (deg), tilt, scale and drift, eased. */
function useShot(angle: PropsOf<"ProductShot">["angle"], spin: "left" | "right", duration: number) {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [0, Math.max(1, duration)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const dir = spin === "left" ? -1 : 1;
  const bob = Math.sin(frame / 26) * 6;
  switch (angle) {
    case "hero": // a turntable sweep, the product rising into place
      return { rotY: dir * interpolate(t, [0, 1], [-38, 38]), rotX: 8, scale: interpolate(t, [0, 0.25, 1], [0.9, 1, 1.03]), y: bob };
    case "orbit":
      return { rotY: dir * interpolate(t, [0, 1], [24, -24]), rotX: interpolate(t, [0, 1], [12, 4]), scale: 1, y: bob };
    case "push": // straight on, pushing in on a detail
      return { rotY: dir * interpolate(t, [0, 1], [-8, 4]), rotX: 4, scale: interpolate(t, [0, 1], [1, 1.22]), y: bob * 0.5 };
    case "side":
      return { rotY: dir * interpolate(t, [0, 1], [-48, -58]), rotX: 6, scale: interpolate(t, [0, 1], [1.02, 1.1]), y: bob };
  }
}

/** A clean drawn product when there's no image: the kind's outline in the theme's colors. */
const Silhouette: React.FC<{ kind: Kind; theme: Theme }> = ({ kind, theme }) => {
  const body = theme.card;
  const edge = theme.accent;
  const glass = `url(#glass-${kind})`;
  const defs = (
    <defs>
      <linearGradient id={`glass-${kind}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={theme.accent} stopOpacity={0.55} />
        <stop offset="0.55" stopColor={theme.accent2} stopOpacity={0.35} />
        <stop offset="1" stopColor="#000" stopOpacity={0.6} />
      </linearGradient>
    </defs>
  );
  const common = { width: "100%", height: "100%", preserveAspectRatio: "xMidYMid meet" } as const;
  switch (kind) {
    case "phone":
    case "tablet":
      return (
        <svg viewBox={kind === "phone" ? "0 0 49 100" : "0 0 74 100"} {...common}>
          {defs}
          <rect x={1} y={1} width={kind === "phone" ? 47 : 72} height={98} rx={kind === "phone" ? 8 : 6} fill={body} stroke={edge} strokeWidth={1.2} />
          <rect x={3.5} y={3.5} width={kind === "phone" ? 42 : 67} height={93} rx={kind === "phone" ? 6 : 4} fill={glass} />
          {kind === "phone" && <rect x={18} y={6} width={13} height={3} rx={1.5} fill="#000" opacity={0.8} />}
        </svg>
      );
    case "laptop":
      return (
        <svg viewBox="0 0 155 100" {...common}>
          {defs}
          <rect x={17} y={2} width={121} height={78} rx={4} fill={body} stroke={edge} strokeWidth={1.2} />
          <rect x={21} y={6} width={113} height={70} rx={2} fill={glass} />
          <path d="M5 84h145l-8 12H13z" fill={body} stroke={edge} strokeWidth={1.2} />
        </svg>
      );
    case "earbuds":
      return (
        <svg viewBox="0 0 110 100" {...common}>
          {defs}
          <rect x={20} y={48} width={70} height={48} rx={20} fill={body} stroke={edge} strokeWidth={1.2} />
          <circle cx={38} cy={30} r={14} fill={glass} stroke={edge} strokeWidth={1.2} />
          <rect x={33} y={36} width={9} height={26} rx={4.5} fill={body} stroke={edge} strokeWidth={1} />
          <circle cx={72} cy={30} r={14} fill={glass} stroke={edge} strokeWidth={1.2} />
          <rect x={68} y={36} width={9} height={26} rx={4.5} fill={body} stroke={edge} strokeWidth={1} />
        </svg>
      );
    case "watch":
      return (
        <svg viewBox="0 0 80 100" {...common}>
          {defs}
          <rect x={22} y={0} width={36} height={22} rx={4} fill={body} opacity={0.8} />
          <rect x={22} y={78} width={36} height={22} rx={4} fill={body} opacity={0.8} />
          <rect x={10} y={18} width={60} height={64} rx={16} fill={body} stroke={edge} strokeWidth={1.2} />
          <rect x={15} y={23} width={50} height={54} rx={12} fill={glass} />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 100 100" {...common}>
          {defs}
          <rect x={6} y={6} width={88} height={88} rx={18} fill={body} stroke={edge} strokeWidth={1.2} />
          <rect x={14} y={14} width={72} height={72} rx={12} fill={glass} />
        </svg>
      );
  }
};

/** The product face: the creator's image (fitted, never stretched) or the silhouette. */
const Face: React.FC<{ image: string | null; kind: Kind; theme: Theme; dim?: number }> = ({ image, kind, theme, dim = 0 }) => (
  <div style={{ position: "absolute", inset: 0, filter: dim ? `brightness(${1 - dim})` : undefined }}>
    {image ? <Img src={staticFile(image)} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <Silhouette kind={kind} theme={theme} />}
  </div>
);

export const ProductShot: React.FC<SceneProps<"ProductShot">> = ({ props, theme, cue, duration }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLayout();
  const wide = l.art.wide;
  // The art area's own coordinate space (the reel's type scale; ArtArea scales it to the layout).
  const W = (l.width - 2 * l.safe.margin) / l.art.scale;
  const H = (l.safe.artBottom - l.safe.artTop) / l.art.scale;
  const shot = useShot(props.angle, props.spin, duration);
  const call = props.callout;

  // The product's box: centered and large on a reel (room for the label below), left of center on a wide frame.
  const aspect = ASPECT[props.kind];
  const maxH = H * (call && !wide ? 0.56 : 0.68);
  const maxW = W * (wide ? 0.46 : 0.82);
  const boxH = Math.min(maxH, maxW / aspect);
  const boxW = boxH * aspect;
  const cx = wide && call ? W * 0.33 : W / 2;
  const cy = call && !wide ? H * 0.38 : H * 0.47;
  const left = cx - boxW / 2;
  const top = cy - boxH / 2;

  // Thickness: a few darker copies behind the face, so the turning product reads as a solid object.
  const layers = 7;
  const depth = Math.max(10, boxW * 0.05);

  // The call-out: the leader line draws on the cue word, then the label pops on and a number counts up.
  const line = useCue(cue, 18);
  const pop = useCue(cue + 6, 12);
  const count = interpolate(frame, [cue + 6, cue + 6 + fps], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  // The anchor turns with the product: its x is foreshortened by the rotation.
  const [ax, ay] = call ? ANCHOR[call.area] : [0.5, 0.5];
  const cos = Math.cos((shot.rotY * Math.PI) / 180);
  const anchorX = cx + (ax - 0.5) * boxW * cos * shot.scale;
  const anchorY = cy + (ay - 0.5) * boxH * shot.scale + shot.y;
  const labelX = wide ? W * 0.62 : W * 0.08;
  const labelW = wide ? W * 0.36 : W * 0.84;
  const labelY = wide ? H * 0.38 : H * 0.74;
  const elbowX = wide ? labelX - 40 : anchorX;
  const elbowY = wide ? labelY + 40 : labelY - 30;
  const path = `M${anchorX} ${anchorY} L${elbowX} ${elbowY}${wide ? ` L${labelX} ${labelY + 40}` : ""}`;
  const len = Math.hypot(elbowX - anchorX, elbowY - anchorY) + (wide ? 40 : 0);
  const shown = call?.countTo !== undefined
    ? `${formatCount(call.countTo * count, call.decimals ?? 0)}${call.suffix ?? ""}`
    : call?.value;

  return (
    <ArtArea style={{ display: "block" }}>
      {/* Studio: a spotlight behind the product and a soft floor line. */}
      <div style={{ position: "absolute", left: cx - boxW, top: cy - boxH * 0.9, width: boxW * 2, height: boxH * 1.8, background: `radial-gradient(closest-side, ${theme.accent}33, transparent)` }} />
      <div style={{ position: "absolute", left: cx - boxW * 0.75, top: top + boxH * 1.02, width: boxW * 1.5, height: boxH * 0.12, background: "radial-gradient(closest-side, rgba(0,0,0,0.55), transparent)", filter: "blur(6px)" }} />
      {/* The product: a 3D plane with thickness, turning with the shot. */}
      <div style={{ position: "absolute", left, top: top + shot.y, width: boxW, height: boxH, perspective: boxW * 4 }}>
        <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transform: `rotateX(${shot.rotX}deg) rotateY(${shot.rotY}deg) scale(${shot.scale})` }}>
          {Array.from({ length: layers }, (_, i) => (
            <div key={i} style={{ position: "absolute", inset: 0, transform: `translateZ(${-((i + 1) * depth) / layers}px)` }}>
              <Face image={props.image} kind={props.kind} theme={theme} dim={0.55} />
            </div>
          ))}
          <div style={{ position: "absolute", inset: 0, transform: "translateZ(0.5px)" }}>
            <Face image={props.image} kind={props.kind} theme={theme} />
            {/* A light sweep across the face as it turns. */}
            <div style={{ position: "absolute", inset: 0, mixBlendMode: "screen", opacity: 0.35, background: `linear-gradient(${100 + shot.rotY * 1.5}deg, transparent 35%, #fff 50%, transparent 65%)`, maskImage: props.image ? `url(${staticFile(props.image)})` : undefined, maskSize: "contain", maskRepeat: "no-repeat", maskPosition: "center" }} />
          </div>
        </div>
      </div>
      {/* Reflection floor: the product mirrored, faded. */}
      <div style={{ position: "absolute", left, top: top + boxH + 4, width: boxW, height: boxH * 0.45, overflow: "hidden", perspective: boxW * 4, opacity: 0.22, maskImage: "linear-gradient(to bottom, #000, transparent 85%)" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: boxW, height: boxH, transformStyle: "preserve-3d", transform: `scaleY(-1) translateY(0) rotateX(${-shot.rotX}deg) rotateY(${shot.rotY}deg) scale(${shot.scale})`, transformOrigin: "top center" }}>
          <Face image={props.image} kind={props.kind} theme={theme} />
        </div>
      </div>
      {call && (
        <>
          <svg width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
            <circle cx={anchorX} cy={anchorY} r={14 * line} fill={theme.accent} opacity={0.9} />
            <circle cx={anchorX} cy={anchorY} r={26 * line} fill="none" stroke={theme.accent} strokeWidth={3} opacity={0.6} />
            <path d={path} fill="none" stroke={theme.accent} strokeWidth={5} strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - line)} />
          </svg>
          <div
            style={{
              position: "absolute",
              left: labelX,
              top: labelY,
              width: labelW,
              opacity: pop,
              transform: `translateY(${interpolate(pop, [0, 1], [24, 0])}px) scale(${interpolate(pop, [0, 1], [0.92, 1])})`,
              transformOrigin: "left center",
              background: theme.card,
              color: theme.cardFg,
              border: `${Math.max(2, theme.borderWidth)}px solid ${theme.accent}`,
              borderRadius: Math.min(theme.radius, 36),
              boxShadow: theme.shadow,
              padding: "26px 34px",
              boxSizing: "border-box",
            }}
          >
            <div style={{ fontSize: 46, fontWeight: 800, color: theme.muted, display: "flex", gap: 16, alignItems: "center" }}>
              <span style={{ color: theme.accent }}>{GLYPH[call.area]}</span>
              <span>{call.name}</span>
            </div>
            <div style={{ fontSize: (shown ?? "").length <= 12 ? 104 : 72, fontWeight: 900, color: theme.accent, lineHeight: 1.05, fontVariantNumeric: "tabular-nums", textShadow: theme.glow }}>{shown}</div>
          </div>
        </>
      )}
    </ArtArea>
  );
};
