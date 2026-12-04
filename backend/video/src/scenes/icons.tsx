// Simple line icons on a 100×100 grid. Plain shapes only: no brand logos.
import type { IconName } from "../../../src/lib/scenes.ts";

const ICON_SHAPES: Record<IconName, React.ReactNode> = {
  server: (
    <>
      <rect x="18" y="14" width="64" height="30" rx="6" />
      <rect x="18" y="56" width="64" height="30" rx="6" />
      <circle cx="32" cy="29" r="3" /><circle cx="32" cy="71" r="3" />
      <path d="M50 29h22M50 71h22" />
    </>
  ),
  database: (
    <>
      <ellipse cx="50" cy="22" rx="32" ry="10" />
      <path d="M18 22v56c0 6 14 10 32 10s32-4 32-10V22" />
      <path d="M18 50c0 6 14 10 32 10s32-4 32-10" />
    </>
  ),
  phone: (
    <>
      <rect x="30" y="10" width="40" height="80" rx="8" />
      <path d="M45 80h10" />
    </>
  ),
  laptop: (
    <>
      <rect x="20" y="22" width="60" height="40" rx="4" />
      <path d="M10 76h80l-6-10H16z" />
    </>
  ),
  lock: (
    <>
      <rect x="22" y="44" width="56" height="42" rx="6" />
      <path d="M34 44V32a16 16 0 0 1 32 0v12" />
      <path d="M50 60v10" />
    </>
  ),
  key: (
    <>
      <circle cx="32" cy="50" r="16" />
      <path d="M48 50h40M76 50v12M86 50v8" />
    </>
  ),
  bug: (
    <>
      <ellipse cx="50" cy="56" rx="20" ry="26" />
      <path d="M50 30v52M30 46H16M30 62H14M30 76l-12 8M70 46h14M70 62h16M70 76l12 8M40 30l-8-12M60 30l8-12" />
    </>
  ),
  cloud: <path d="M28 76h46a16 16 0 0 0 2-32 22 22 0 0 0-42-6 18 18 0 0 0-6 38z" />,
  user: (
    <>
      <circle cx="50" cy="34" r="16" />
      <path d="M18 88c2-18 16-28 32-28s30 10 32 28" />
    </>
  ),
  users: (
    <>
      <circle cx="38" cy="36" r="13" />
      <path d="M12 84c2-16 12-24 26-24s24 8 26 24" />
      <circle cx="68" cy="32" r="11" />
      <path d="M66 54c12 0 20 8 22 22" />
    </>
  ),
  clock: (
    <>
      <circle cx="50" cy="50" r="36" />
      <path d="M50 28v22l14 10" />
    </>
  ),
  check: <path d="M18 52l22 22 44-46" />,
  cross: <path d="M24 24l52 52M76 24L24 76" />,
  warning: (
    <>
      <path d="M50 12L90 84H10z" />
      <path d="M50 40v20M50 70v2" />
    </>
  ),
  code: <path d="M36 28L14 50l22 22M64 28l22 22-22 22M56 20L44 80" />,
  file: (
    <>
      <path d="M26 10h34l18 18v62H26z" />
      <path d="M60 10v18h18M38 50h26M38 64h26M38 78h16" />
    </>
  ),
  globe: (
    <>
      <circle cx="50" cy="50" r="36" />
      <ellipse cx="50" cy="50" rx="16" ry="36" />
      <path d="M14 50h72M20 32h60M20 68h60" />
    </>
  ),
  bolt: <path d="M56 8L22 56h24l-6 36 36-50H52z" />,
  mail: (
    <>
      <rect x="12" y="24" width="76" height="52" rx="6" />
      <path d="M14 28l36 26 36-26" />
    </>
  ),
  cart: (
    <>
      <path d="M8 18h14l10 46h48l8-32H26" />
      <circle cx="38" cy="80" r="6" /><circle cx="74" cy="80" r="6" />
    </>
  ),
  gear: (
    <>
      <circle cx="50" cy="50" r="14" />
      <path d="M50 12v14M50 74v14M12 50h14M74 50h14M23 23l10 10M67 67l10 10M77 23L67 33M33 67L23 77" />
      <circle cx="50" cy="50" r="28" />
    </>
  ),
  search: (
    <>
      <circle cx="42" cy="42" r="26" />
      <path d="M61 61l25 25" />
    </>
  ),
  chart: <path d="M14 86h74M24 74V50M44 74V30M64 74V44M84 74V16" />,
  shield: (
    <>
      <path d="M50 10l34 12v26c0 22-14 36-34 44-20-8-34-22-34-44V22z" />
      <path d="M36 50l10 10 20-20" />
    </>
  ),
  terminal: (
    <>
      <rect x="10" y="18" width="80" height="64" rx="6" />
      <path d="M24 40l14 12-14 12M46 66h22" />
    </>
  ),
  money: (
    <>
      <rect x="10" y="26" width="80" height="48" rx="6" />
      <circle cx="50" cy="50" r="12" />
      <path d="M22 38v24M78 38v24" />
    </>
  ),
  box: (
    <>
      <path d="M50 10l38 18v44L50 90 12 72V28z" />
      <path d="M12 28l38 18 38-18M50 46v44" />
    </>
  ),
  arrow: <path d="M12 50h72M60 26l24 24-24 24" />,
};

export const Icon: React.FC<{ name: IconName; size: number; color: string; strokeWidth?: number }> = ({
  name, size, color, strokeWidth = 7,
}) => (
  <svg width={size} height={size} viewBox="0 0 100 100" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    {ICON_SHAPES[name]}
  </svg>
);
