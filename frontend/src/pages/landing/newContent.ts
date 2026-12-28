// S46.5 (#268): the words of the landing page while the new app is on. Only features that work today.
export const TITLE = "Let's Go Social: One idea in, a week of teaching posts out";

export const NEW_NAV = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "What you get" },
  { href: "#faq", label: "FAQ" },
] as const;

export const NEW_HERO = {
  eyebrow: "For coaches and teachers, anywhere in the world",
  title: ["One idea in,", "a week of teaching posts out."],
  sub: "Type or say what you want to teach. Get videos, pictures and posts to check, approve and schedule.",
};

export const NEW_STEPS = [
  { title: "Share an idea", body: "Type it, say it, or add a link or a file." },
  { title: "Say yes to the plan", body: "See the main points and the story, and change anything you like." },
  { title: "Check and schedule", body: "Read every draft, approve it and pick when it goes out." },
] as const;

export const NEW_FEATURES = [
  { title: "Teaching videos", body: "Voice, captions and motion, made from the story you approved. In English or Hinglish." },
  { title: "Posts, carousels and guides", body: "Text posts, photo posts, carousel pages and PDF guides, written for each platform." },
  { title: "Your brand and voice", body: "Your colours and logo, and your own cloned voice if you choose to record it." },
  { title: "One calendar", body: "See the week or month, move posts and fill empty days." },
  { title: "YouTube, Instagram, LinkedIn and X", body: "Posted for you at the time you pick where the platform is open to us. Where it isn't yet, we remind you and you post by hand." },
  { title: "Results", body: "See the numbers the platforms give us for your posts." },
] as const;

export const NEW_FAQ = [
  { q: "Is anything posted without my approval?", a: "No. You approve every post before it goes out." },
  { q: "Is the content made by AI?", a: "Yes, AI drafts it from your idea. AI can be wrong, so check every draft before you approve it." },
  { q: "Which languages are videos made in?", a: "English and Hinglish today." },
  { q: "How do I delete my data?", a: "In Settings you can download your posts and delete your account. The data deletion page has the details." },
] as const;
