// E45 S45.2 (#156): the status badge's words and colour tones, the platforms and the post types. One list each.
export const STATUSES = {
  check: { label: "Needs your check", tone: "amber", sign: "!" },
  approved: { label: "Approved", tone: "mint", sign: "✓" },
  making: { label: "Being made", tone: "plain", sign: "…" },
  stopped: { label: "Video stopped", tone: "red", sign: "■" },
  story: { label: "Read the story", tone: "amber", sign: "¶" },
  scheduled: { label: "Scheduled", tone: "plain", sign: "◷" },
  posted: { label: "Posted", tone: "mint", sign: "↗" },
  failed: { label: "Failed", tone: "red", sign: "×" },
  disconnected: { label: "Not connected", tone: "grey", sign: "○" },
} as const;
export type StatusId = keyof typeof STATUSES;

export const PLATFORMS = { youtube: "YouTube", instagram: "Instagram", linkedin: "LinkedIn", x: "X" } as const;
export type PlatformId = keyof typeof PLATFORMS;

export const POST_TYPES = { video: "Video", text: "Text", photo: "Photo", carousel: "Carousel", pdf: "PDF" } as const;
export type PostTypeId = keyof typeof POST_TYPES;
