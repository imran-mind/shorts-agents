#!/usr/bin/env node
// #24: fails when a tracked file holds something shaped like a real secret (Google, Anthropic, OpenAI, GitHub,
// Telegram, Slack, private keys, a MongoDB URI with a password). Test fakes are allowed when they say so
// ("FAKE", "example", runs of the alphabet or digits). No packages: `git ls-files` + regular expressions.
// Usage: node scripts/secret-scan.mjs            (the working tree's tracked files)
//        node scripts/secret-scan.mjs --history  (every commit's added lines, slower)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PATTERNS = [
  ["Google API key", /AIza[0-9A-Za-z_-]{35}/g],
  ["Google OAuth secret", /GOCSPX-[A-Za-z0-9_-]{24,}/g],
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{30,}/g],
  ["OpenAI key", /sk-(?:proj-)?[A-Za-z0-9_-]{40,}/g],
  ["GitHub token", /gh[pousr]_[A-Za-z0-9]{36,}/g],
  ["Telegram bot token", /\b[0-9]{8,10}:AA[0-9A-Za-z_-]{33}\b/g],
  ["Slack token", /xox[abpr]-[0-9A-Za-z-]{10,}/g],
  ["Private key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |)PRIVATE KEY-----/g],
  ["MongoDB URI with a password", /mongodb(?:\+srv)?:\/\/[^\s"'<:/]+:[^\s"'<@]{8,}@[a-z0-9.-]+/gi],
];
const FAKE = /fake|example|abcdef|0123456789|xxxx|s3cret|placeholder|dummy|secret-|wrong|this-is|<|\.\.\./i;

const findings = [];
const check = (where, text) => {
  for (const [name, re] of PATTERNS)
    for (const m of text.matchAll(re)) if (!FAKE.test(m[0])) findings.push(`${where}: ${name} (${m[0].slice(0, 8)}…)`);
};

if (process.argv.includes("--history")) {
  const log = execFileSync("git", ["log", "--all", "-p", "--no-color", "--unified=0"], { maxBuffer: 1 << 30 }).toString();
  let commit = "";
  for (const line of log.split("\n")) {
    if (line.startsWith("commit ")) commit = line.slice(7, 15);
    else if (line.startsWith("+") && !line.startsWith("+++")) check(`commit ${commit}`, line);
  }
} else {
  const files = execFileSync("git", ["ls-files", "-z"]).toString().split("\0").filter(Boolean);
  for (const f of files) {
    if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|mp3|mp4|wav|pdf|lock)$/i.test(f)) continue;
    let text;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    check(f, text);
  }
}
if (findings.length) {
  console.error(`Possible secrets (rotate any real one, then remove it):\n${findings.map((x) => `  ${x}`).join("\n")}`);
  process.exit(1);
}
console.log("No secrets found.");
