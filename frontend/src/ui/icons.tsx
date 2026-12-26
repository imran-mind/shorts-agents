// S45.2 (#156): hand-drawn line icons for the 4 platforms and the 5 post types (no icon library).
import type { ReactNode } from "react";
import { PLATFORMS, POST_TYPES, type PlatformId, type PostTypeId } from "../lib/status.ts";

const PLATFORM: Record<PlatformId, ReactNode> = {
  youtube: (<><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="M10 9.5v5l4.5-2.5z" /></>),
  instagram: (<><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17 7h.01" /></>),
  linkedin: (<><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 11v6M8 7.5h.01M12 17v-6M12 13.5c0-3 5-3.500 5 0V17" /></>),
  x: <path d="M4 4l16 16M20 4L4 20" />,
};
const TYPE: Record<PostTypeId, ReactNode> = {
  video: (<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9v6l5-3z" /></>),
  text: <path d="M5 6h14M5 10h14M5 14h14M5 18h8" />,
  photo: (<><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.800" /><path d="M5 19l6-6 3 3 2-2 4 4" /></>),
  carousel: (<><rect x="7" y="4" width="10" height="16" rx="2" /><path d="M3 7v10M21 7v10" /></>),
  pdf: (<><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 13h6M9 17h4" /></>),
};

const Svg = ({ label, children }: { label: string; children: ReactNode }) => (
  <svg className="uicon" viewBox="0 0 24 24" role="img" aria-label={label}>
    {children}
  </svg>
);
export const PlatformIcon = ({ platform }: { platform: PlatformId }) => <Svg label={PLATFORMS[platform]}>{PLATFORM[platform]}</Svg>;
export const PostTypeIcon = ({ type }: { type: PostTypeId }) => <Svg label={POST_TYPES[type]}>{TYPE[type]}</Svg>;
