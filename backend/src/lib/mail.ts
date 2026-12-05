// Email over SMTP (S13.1): the login codes. A small client on node:tls, no library. Gmail by default
// (SMTP_USER = the Gmail address, SMTP_PASS = a Google app password: free, about 500 emails a day).
import { randomBytes } from "node:crypto";
import { connect as tlsConnect } from "node:tls";
import type { Duplex } from "node:stream";

export interface MailEnv {
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
}

export interface MailSettings {
  host: string;
  port: number;
  user: string;
  pass: string;
  /** The From header, e.g. "Shorts Agent <me@gmail.com>". */
  from: string;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Sends one email; replaced by a fake in tests. */
export type Mailer = (mail: Mail) => Promise<void>;

const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** A plain address (no name, no CR/LF), at most 254 characters. */
export const isEmail = (s: string) => s.length <= 254 && EMAIL.test(s);

/** SMTP settings from the environment; null when SMTP_USER or SMTP_PASS is missing (no email, login off). */
export function mailSettings(env: MailEnv): MailSettings | null {
  const user = env.SMTP_USER?.trim() ?? "";
  const pass = (env.SMTP_PASS ?? "").replace(/\s+/g, ""); // Google shows app passwords in groups of 4
  if (!user || !pass) return null;
  if (!isEmail(user)) throw new Error("SMTP_USER in backend/.env must be an email address (your Gmail address)");
  const host = env.SMTP_HOST?.trim() || "smtp.gmail.com";
  if (!/^[A-Za-z0-9.-]+$/.test(host)) throw new Error("SMTP_HOST in backend/.env must be a host name");
  const port = Number(env.SMTP_PORT?.trim() || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SMTP_PORT in backend/.env must be a port number (465 for Gmail)");
  const from = env.SMTP_FROM?.trim() || `Shorts Agent <${user}>`;
  if (/[\r\n]/.test(from)) throw new Error("SMTP_FROM in backend/.env must be one line");
  return { host, port, user, pass, from };
}

/** A header value: ASCII as is, anything else as an encoded word. */
function headerText(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
}

/** The message as sent after DATA: headers, a blank line, the body with CRLF line ends and dot-stuffing. */
export function formatMessage(mail: Mail, from: string, date: Date, id: string): string {
  if (!isEmail(mail.to)) throw new Error(`"${mail.to}" isn't an email address`);
  if (/[\r\n]/.test(mail.subject)) throw new Error("the subject must be one line");
  const domain = (/@([^>\s]+)>?\s*$/.exec(from)?.[1] ?? "localhost").replace(/[^A-Za-z0-9.-]/g, "");
  const headers = [
    `From: ${from}`,
    `To: <${mail.to}>`,
    `Subject: ${headerText(mail.subject)}`,
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${id}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  const body = mail.text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => (l.startsWith(".") ? `.${l}` : l))
    .join("\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${body}\r\n`;
}

/** Opens the connection to the SMTP server (implicit TLS); replaced by a plain socket in tests. */
export type Connect = (host: string, port: number) => Duplex;

const tls: Connect = (host, port) => tlsConnect({ host, port, servername: host });

/** One SMTP conversation: reads replies (multi-line "250-..." up to "250 ...") and sends commands. */
function conversation(socket: Duplex) {
  let buf = "";
  let lines: string[] = [];
  const waiting: Array<{ done: (r: { code: number; text: string }) => void; fail: (e: Error) => void }> = [];
  const ready: Array<{ code: number; text: string }> = [];
  let broken: Error | null = null;

  const flush = () => {
    while (ready.length && waiting.length) waiting.shift()!.done(ready.shift()!);
    if (broken) while (waiting.length) waiting.shift()!.fail(broken);
  };
  socket.on("data", (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        ready.push({ code: Number(line.slice(0, 3)), text: lines.map((l) => l.slice(4)).join(" ").trim() });
        lines = [];
      }
    }
    flush();
  });
  const end = (e: Error) => {
    broken ??= e;
    flush();
  };
  socket.on("error", (e: Error) => end(new Error(`the mail server connection failed: ${e.message}`)));
  socket.on("close", () => end(new Error("the mail server closed the connection")));

  const reply = () => new Promise<{ code: number; text: string }>((done, fail) => {
    waiting.push({ done, fail });
    flush();
  });
  return {
    reply,
    async send(line: string, expect: number[], what: string) {
      socket.write(`${line}\r\n`);
      const r = await reply();
      if (!expect.includes(r.code)) throw new Error(`${what}: the mail server answered ${r.code} ${r.text.slice(0, 200)}`);
      return r;
    },
  };
}

/** Sends one email. Errors say what to fix and never contain the password. */
export async function sendMail(mail: Mail, s: MailSettings, opts: { connect?: Connect; timeoutMs?: number; now?: Date } = {}): Promise<void> {
  const message = formatMessage(mail, s.from, opts.now ?? new Date(), randomBytes(12).toString("hex"));
  const socket = (opts.connect ?? tls)(s.host, s.port);
  const timer = setTimeout(() => socket.destroy(new Error(`no answer from ${s.host}:${s.port} in time`)), opts.timeoutMs ?? 15_000);
  const c = conversation(socket);
  try {
    const hello = await c.reply();
    if (hello.code !== 220) throw new Error(`the mail server greeted with ${hello.code} ${hello.text.slice(0, 200)}`);
    await c.send("EHLO shorts-agent.local", [250], "EHLO");
    const auth = Buffer.from(`\0${s.user}\0${s.pass}`, "utf8").toString("base64");
    socket.write(`AUTH PLAIN ${auth}\r\n`);
    const r = await c.reply();
    if (r.code !== 235)
      throw new Error(`${s.host} refused the login (${r.code}): check SMTP_USER and SMTP_PASS in backend/.env (for Gmail, an app password from myaccount.google.com/apppasswords, with 2-step verification on)`);
    await c.send(`MAIL FROM:<${s.user}>`, [250], "MAIL FROM");
    await c.send(`RCPT TO:<${mail.to}>`, [250, 251], `the address ${mail.to}`);
    await c.send("DATA", [354], "DATA");
    await c.send(`${message}.`, [250], "sending the message");
    await c.send("QUIT", [221], "QUIT").catch(() => {}); // the message is already accepted
  } finally {
    clearTimeout(timer);
    socket.end();
  }
}

/** A Mailer bound to these settings. */
export const smtpMailer = (s: MailSettings, connect?: Connect): Mailer => (mail) => sendMail(mail, s, { ...(connect ? { connect } : {}) });
