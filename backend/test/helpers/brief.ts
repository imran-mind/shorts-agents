// A raw research brief for tests (the same shape the research step gets back from the AI).
import type { ResearchBriefRaw } from "../../src/lib/schemas.ts";

export const briefRaw = (over: Partial<ResearchBriefRaw> = {}): ResearchBriefRaw => ({
  topic: "DNS caching",
  whyNow: "ignored for a given topic",
  summary: "DNS answers are cached.",
  facts: [
    { id: "F1", text: "Resolvers cache answers for the record's TTL.", sourceIds: ["S1"], date: "", kind: "fact" },
    { id: "F2", text: "Cloudflare's 1.1.1.1 launched in April 2018.", sourceIds: ["S2"], date: "2018-04", kind: "news" },
    { id: "F5", text: "A TTL of 300 means five minutes.", sourceIds: ["S1"], date: "", kind: "number" },
  ],
  sources: [
    { id: "S1", url: "https://www.rfc-editor.org/rfc/rfc1035", title: "RFC 1035", publisher: "", date: "1987-11", tier: 3 },
    { id: "S2", url: "https://blog.cloudflare.com/announcing-1111/", title: "1.1.1.1", publisher: "Cloudflare", date: "2018-04-01", tier: 1 },
  ],
  angles: [
    { id: "A1", title: "Myth", hook: "Your DNS is not live.", why: "People think it is." },
    { id: "A2", title: "Number", hook: "Five minutes.", why: "A concrete number." },
  ],
  myths: [],
  timeline: [],
  openQuestions: [],
  confidence: "high",
  ...over,
} as ResearchBriefRaw);
