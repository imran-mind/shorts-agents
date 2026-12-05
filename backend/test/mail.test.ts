import assert from "node:assert/strict";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { test, type TestContext } from "node:test";
import { formatMessage, isEmail, mailSettings, sendMail, type MailSettings } from "../src/lib/mail.ts";

/** A fake SMTP server: records commands and the message; `password` is the one it accepts. */
function fakeSmtp(t: TestContext, password = "app-pass") {
  const seen: string[] = [];
  let message = "";
  const server = createServer((sock: Socket) => {
    let inData = false;
    let buf = "";
    sock.write("220 fake ESMTP\r\n");
    sock.on("data", (c) => {
      buf += c.toString("utf8");
      if (inData) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        message = buf.slice(0, end + 2);
        buf = buf.slice(end + 5);
        inData = false;
        sock.write("250 queued\r\n");
      }
      let i: number;
      while (!inData && (i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        seen.push(line);
        if (line.startsWith("EHLO")) sock.write("250-fake\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (line.startsWith("AUTH PLAIN ")) {
          const [, user, pass] = Buffer.from(line.slice(11), "base64").toString("utf8").split("\0");
          sock.write(user === "me@gmail.com" && pass === password ? "235 ok\r\n" : "535 5.7.8 Username and Password not accepted\r\n");
        } else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) sock.write("250 ok\r\n");
        else if (line === "DATA") {
          inData = true;
          sock.write("354 go\r\n");
        } else if (line === "QUIT") sock.end("221 bye\r\n");
      }
    });
  });
  return new Promise<{ seen: string[]; message: () => string; settings: MailSettings; connect: () => Socket }>((done) =>
    server.listen(0, "127.0.0.1", () => {
      t.after(() => server.close());
      const port = (server.address() as AddressInfo).port;
      const settings = mailSettings({ SMTP_USER: "me@gmail.com", SMTP_PASS: "app-pass" })!;
      done({ seen, message: () => message, settings, connect: () => connect(port, "127.0.0.1") });
    }),
  );
}

test("mailSettings: off without user or password; Gmail by default; app password spaces dropped; bad values refused", () => {
  assert.equal(mailSettings({}), null);
  assert.equal(mailSettings({ SMTP_USER: "me@gmail.com" }), null);
  assert.deepEqual(mailSettings({ SMTP_USER: "me@gmail.com", SMTP_PASS: "abcd efgh ijkl mnop" }), {
    host: "smtp.gmail.com",
    port: 465,
    user: "me@gmail.com",
    pass: "abcdefghijklmnop",
    from: "Shorts Agent <me@gmail.com>",
  });
  assert.throws(() => mailSettings({ SMTP_USER: "nope", SMTP_PASS: "x" }), /SMTP_USER/);
  assert.throws(() => mailSettings({ SMTP_USER: "me@gmail.com", SMTP_PASS: "x", SMTP_PORT: "abc" }), /SMTP_PORT/);
  assert.throws(() => mailSettings({ SMTP_USER: "me@gmail.com", SMTP_PASS: "x", SMTP_FROM: "a\r\nBcc: x@y.z" }), /SMTP_FROM/);
});

test("isEmail and the message: no header injection, CRLF lines, dot-stuffing, UTF-8 subject encoded", () => {
  assert.ok(isEmail("a.b+c@example.co.in"));
  for (const bad of ["a@b", "a b@c.de", "a@b.c\r\nBcc: x@y.z", "<a@b.cd>", ""]) assert.ok(!isEmail(bad), bad);
  assert.throws(() => formatMessage({ to: "x@y.zz\r\nBcc: v@w.xx", subject: "s", text: "t" }, "A <a@b.cd>", new Date(0), "id"), /isn't an email/);
  assert.throws(() => formatMessage({ to: "x@y.zz", subject: "s\r\nBcc: v@w.xx", text: "t" }, "A <a@b.cd>", new Date(0), "id"), /one line/);
  const m = formatMessage({ to: "x@y.zz", subject: "Code: 123 ✓", text: "one\n.two\nthree" }, "A <a@b.cd>", new Date(0), "abc");
  assert.match(m, /^From: A <a@b\.cd>\r\nTo: <x@y\.zz>\r\nSubject: =\?UTF-8\?B\?.+\?=\r\n/);
  assert.match(m, /Message-ID: <abc@b\.cd>/);
  assert.ok(m.endsWith("\r\n\r\none\r\n..two\r\nthree\r\n"));
});

test("sendMail: the whole SMTP conversation, and the message arrives", async (t) => {
  const f = await fakeSmtp(t);
  await sendMail({ to: "you@example.com", subject: "Hi", text: "Line\n.dot" }, f.settings, { connect: f.connect });
  assert.deepEqual(
    f.seen.map((l) => l.split(" ")[0]),
    ["EHLO", "AUTH", "MAIL", "RCPT", "DATA", "QUIT"],
  );
  assert.ok(f.seen.includes("MAIL FROM:<me@gmail.com>") && f.seen.includes("RCPT TO:<you@example.com>"));
  assert.match(f.message(), /To: <you@example\.com>/);
  assert.ok(f.message().endsWith("Line\r\n..dot\r\n"));
});

test("sendMail: a refused password says what to fix and never shows the password", async (t) => {
  const f = await fakeSmtp(t, "the-right-one");
  await assert.rejects(
    sendMail({ to: "you@example.com", subject: "Hi", text: "x" }, f.settings, { connect: f.connect }),
    (e: Error) => /refused the login \(535\).*app password/.test(e.message) && !e.message.includes("app-pass"),
  );
});
