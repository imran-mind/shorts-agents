// E36 (issue #50): the LinkedIn workspace's pure helpers (checks before an upload, words), with node:test files.

export const PDF_MAX_MB = 5;

/** S36.1: why a chosen file can't be the profile PDF, or null when it can go. */
export function pdfProblem(file: { name: string; type: string; size: number }): string | null {
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!pdf) return "Choose the PDF LinkedIn made (Profile.pdf)";
  if (file.size === 0) return "That file is empty";
  if (file.size > PDF_MAX_MB * 1024 * 1024) return `The PDF is too big: the limit is ${PDF_MAX_MB} MB`;
  return null;
}

/** The setup steps, as the stepper shows them. */
export const SETUP_STEPS = [
  ["profile", "Your profile"],
  ["review", "Review"],
  ["types", "Post types"],
] as const;

/** S36.2: the voice choices on Profile & voice. */
export const LANGUAGES = [
  ["en", "English"],
  ["hi", "Hindi"],
  ["hinglish", "Hinglish"],
] as const;
export const TONES = ["Friendly expert", "Story-teller", "Straight to the point", "Thoughtful"] as const;

/** S36.2: a skill typed into "+ Add": trimmed, at most 60 characters, never twice (any case). */
export function addChip(list: string[], raw: string): string[] {
  const v = raw.trim().slice(0, 60);
  if (!v || list.some((x) => x.toLowerCase() === v.toLowerCase())) return list;
  return [...list, v];
}
