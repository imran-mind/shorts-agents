// E20 · every word of the public landing page, in one place, so the owner can edit copy without touching components.
// Anything marked TODO(owner) is a placeholder for business facts only the owner can give: fill it in before launch.

export const BRAND = "Let's Go Social";

export const NAV_LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
] as const;

export const HERO = {
  eyebrow: "AI agents for your social media",
  title: ["Your social media,", "run by AI agents."],
  rotating: ["Create", "Schedule", "Post", "Grow"],
  rotatingLead: "On autopilot:",
  sub: "Go social without the grind. Save time, save energy, save money.",
  primary: { label: "Get started free", href: "/signup" },
  secondary: { label: "See how it works", href: "#how" },
  note: "No password: sign in with a code sent to your email.",
};

/** The storyline's captions, one per act of the hero animation. */
export const ACTS = ["The grind", "Agents take over", "Created & scheduled", "Growing on autopilot"] as const;

/**
 * The counters in the hero animation and the Save section. TODO(owner): these are illustrative estimates for a creator
 * posting one Short a day, not measured results. Replace them with your own measured numbers when you have them.
 */
export const SAVINGS = [
  { icon: "⏱️", key: "time", value: 12, prefix: "", suffix: " h", label: "Time", detail: "saved every week: no scripting, editing or uploading by hand" },
  { icon: "⚡️", key: "energy", value: 1, prefix: "", suffix: " tap", label: "Energy", detail: "to approve a post from your phone, and that's your whole job" },
  { icon: "💰", key: "money", value: 1000, prefix: "$", suffix: "+", label: "Money", detail: "a month kept, compared with hiring an editor and a social media manager" },
] as const;
export const SAVINGS_NOTE = "Illustrative estimates for a creator posting one Short a day."; // TODO(owner): replace with measured figures

export const BEFORE_AFTER = {
  before: {
    title: "Without Let's Go Social",
    items: ["Hours of scripting and editing for every clip", "Posting by hand, app by app", "Inconsistent: you miss days, the algorithm forgets you", "Burnout before the growth shows up"],
  },
  after: {
    title: "With Let's Go Social",
    items: ["AI agents research, write and make the video", "Scheduled and posted for you, at the right time", "Consistent every single day, even on your busiest week", "Effortless: you approve with one tap"],
  },
};

export const STEPS = [
  { n: "01", title: "Connect your accounts", body: "Sign in with your email and connect your channel. Your keys stay encrypted and only ever work for you." },
  { n: "02", title: "Tell your agents your goals", body: "Your niche, your audience, your voice and when you want to post. Your agents turn that into a plan." },
  { n: "03", title: "Watch them post and grow", body: "Agents create, schedule and publish after your one-tap approval, then learn from every result." },
] as const;

export const FEATURES = [
  { icon: "spark", title: "AI content creation", body: "Agents research what's working in your niche, write hooks and scripts, and fact-check every claim." },
  { icon: "film", title: "Short-form video generation", body: "Voice, captions, motion and a cover, rendered as a ready-to-post vertical video." },
  { icon: "calendar", title: "Auto-scheduling", body: "Each post lands on your calendar at the time your audience is watching." },
  // TODO(owner): today Let's Go Social publishes to YouTube Shorts; update this line as more platforms go live.
  { icon: "share", title: "Multi-platform posting", body: "Publish where your audience is. YouTube Shorts today, with more platforms on the way." },
  { icon: "chart", title: "Analytics", body: "Every video is checked after three days: what worked, what flopped, and why." },
  { icon: "voice", title: "Brand-voice learning", body: "Lessons from your results shape the next script, and your videos can even speak in your own cloned voice." },
] as const;

export const AGENTS = [
  { name: "Content Agent", role: "Researches trends and outliers, writes the hook and the script, and fact-checks it.", hue: "v" },
  { name: "Shorts Agent", role: "Turns the script into a finished Short: voice, captions, animation and cover.", hue: "p" },
  { name: "Scheduler Agent", role: "Picks the slot, asks for your one-tap approval and schedules the post.", hue: "o" },
  { name: "Analytics Agent", role: "Reads day-3 results, writes lessons and makes the next video better.", hue: "g" },
] as const;

/** TODO(owner): set the real plans. A price of "TODO" shows "Coming soon" on the page. */
export const PRICING = [
  { name: "Starter", price: "TODO", period: "", blurb: "Try it on your own channel.", features: ["TODO(owner): videos per day", "TODO(owner): what's included"], cta: "Get started", featured: false },
  { name: "Creator", price: "TODO", period: "/month", blurb: "Post every day on autopilot.", features: ["TODO(owner): videos per day", "TODO(owner): what's included"], cta: "Get started", featured: true },
  { name: "Studio", price: "TODO", period: "/month", blurb: "For teams and several brands.", features: ["TODO(owner): seats and channels", "TODO(owner): what's included"], cta: "Talk to us", featured: false },
] as const;

export const FAQ = [
  {
    q: "What is Let's Go Social?",
    a: "A team of AI agents that runs your social media for you. They find ideas, write scripts, make short-form videos, schedule them and post them, then learn from the results.",
  },
  {
    q: "Does anything get posted without my approval?",
    a: "No. Every video waits for your approval, on your phone or in the dashboard, before it is published.",
  },
  {
    q: "Which platforms does it support?",
    // TODO(owner): update as platforms are added.
    a: "YouTube Shorts today. More platforms are on the way.",
  },
  {
    q: "Do I need to be technical or know how to edit video?",
    a: "No. You tell your agents your niche and goals once; they handle scripting, voice, captions and editing.",
  },
  {
    q: "Can the videos use my own voice?",
    a: "Yes. Record a short paragraph once and your videos can be voiced with your own cloned voice, with your consent.",
  },
  {
    q: "What happens to my data?",
    a: "Your keys are stored encrypted and only used for your own videos, and video files are deleted a day after they're done. The privacy policy has the details.",
  },
  {
    q: "How do I sign in?",
    a: "With your email: we send you a 6-digit code. There's no password to remember.",
  },
] as const;

export const FINAL_CTA = { title: "Let your AI agents take it from here.", sub: "Set it up in minutes. Approve with one tap. Grow while you live your life.", cta: "Get started free" };

/** TODO(owner): your profile links. A social with no url is not shown. */
export const SOCIALS: { name: "YouTube" | "Instagram" | "X" | "LinkedIn"; url: string }[] = [
  { name: "YouTube", url: "" },
  { name: "Instagram", url: "" },
  { name: "X", url: "" },
  { name: "LinkedIn", url: "" },
];
