// S46.5 (#268): Privacy, Terms and data deletion for the new app. A DRAFT: shown only while sections.unifiedApp is
// on, which must wait for Imran's approval (S61.7). It is not legal advice. Say only what the app does.
import type { ReactNode } from "react";
import { CONTACT_EMAIL, type LegalPageId } from "../../lib/legal.ts";

const UPDATED = "28 December 2026";

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">{children}</a>
);

const Contact = () =>
  CONTACT_EMAIL ? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> : <>the address your login codes come from</>;

function Privacy(): ReactNode {
  return (
    <>
      <h1>Privacy policy</h1>
      <h2>Signing in</h2>
      <p>
        You sign in with a code sent to your email, or with Google. From Google we ask only for your name, email address and profile photo, to know who you are.
        A cookie keeps you signed in.
      </p>
      <h2>What we keep</h2>
      <ul>
        <li>Your email address and name, your settings and your brand (colours, logo and photos you add).</li>
        <li>Your ideas, plans, stories, drafts, posts and their schedule and results, and what each one cost to make.</li>
        <li><b>Sources:</b> for a link or file you add, we keep the text we read from it and the link.</li>
        <li>
          <b>Recordings:</b> a spoken idea is sent to OpenAI to be written down. A recording you upload to make a video is stored to make that video. To clone your voice you
          record a short paragraph; it is sent once to the voice provider and we keep only the voice id and when you agreed.
        </li>
        <li>For each account you connect, a login token, stored encrypted.</li>
      </ul>
      <h2>The four platforms</h2>
      <ul>
        <li>
          <b>YouTube:</b> we read your channel's details, your videos' titles and counts and their analytics, and upload the videos you approve with their thumbnail.
          We use YouTube API Services: by connecting you agree to the <Out href="https://www.youtube.com/t/terms">YouTube Terms of Service</Out>, and the{" "}
          <Out href="https://policies.google.com/privacy">Google Privacy Policy</Out> applies. You can also remove our access in your{" "}
          <Out href="https://myaccount.google.com/permissions">Google account permissions</Out>. Our use of information from Google APIs follows the{" "}
          <Out href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</Out>, including the Limited Use requirements.
        </li>
        <li><b>Instagram:</b> we read your account's basic details and your posts' likes and comment counts, and publish the posts you approve.</li>
        <li><b>LinkedIn:</b> we read your name and account id, and publish the posts you approve.</li>
        <li><b>X:</b> we read your username and your posts' public numbers, and publish the posts you approve.</li>
      </ul>
      <p>We never post anything you haven't approved, and we don't sell your data or use it for ads.</p>
      <h2>AI and other services</h2>
      <p>
        To make your content, your ideas, sources and drafts (and channel details and results, to improve them) go to the AI in use (Anthropic's Claude, OpenAI or Google
        Gemini), which may search the web to check facts. Voice text goes to Google, Fish Audio or Sarvam, and picture descriptions to Google Gemini or fal.ai. We send
        email through Gmail. Our server and file storage run on Google Cloud. We may record usage events (what ran, how long, what it cost, not your text) with New Relic.
        Each service handles data under its own privacy policy.
      </p>
      <h2>Payment</h2>
      <p>There are no paid plans yet. We don't ask for or keep any card details.</p>
      <h2>Protection</h2>
      <p>The site is served over HTTPS. Login tokens and keys are encrypted before they are stored, and each account's data is kept apart. Only the operator can reach the server.</p>
      <h2>Disconnect, download and delete</h2>
      <p>
        Disconnect any account on the Accounts screen; we stop posting there and remove its login token. Settings lets you download your posts and ideas and delete your
        account. See <a href="/delete-data">Delete your data</a>. Video files are deleted a day after they're done.
      </p>
      <h2>Contact</h2>
      <p>Write to <Contact />.</p>
    </>
  );
}

function Terms(): ReactNode {
  return (
    <>
      <h1>Terms of use</h1>
      <h2>The service</h2>
      <p>Let's Go Social turns your ideas into videos and posts, and publishes or reminds you to publish the ones you approve. It runs on a shared server with monthly limits.</p>
      <h2>Plans and cancelling</h2>
      <p>There are no paid plans yet, so nothing is charged and there is nothing to cancel. Before we ever charge you, we will show the price and how to cancel.</p>
      <h2>AI made content</h2>
      <p>AI drafts your content and can make mistakes, even after a fact check. Platforms may require you to say that content was made with AI.</p>
      <h2>You approve every post</h2>
      <p>
        Nothing is published until you approve it. Check each post first: you are responsible for what you publish and for having the right to use what you upload. Don't
        copy other people's work or make misleading, hateful or illegal content.
      </p>
      <h2>Your accounts</h2>
      <p>You agree to follow the terms of every platform you connect, including the <Out href="https://www.youtube.com/t/terms">YouTube Terms of Service</Out>.</p>
      <h2>Ending your account</h2>
      <p>You can delete your account at any time, as <a href="/delete-data">Delete your data</a> explains. What you published on a platform stays there.</p>
      <h2>No guarantee</h2>
      <p>The service is provided as it is. We may limit or close an account that misuses it, and may change these terms; the date below shows the latest version.</p>
      <h2>Contact</h2>
      <p>Write to <Contact />.</p>
    </>
  );
}

function DeleteData(): ReactNode {
  return (
    <>
      <h1>Delete your data</h1>
      <h2>Delete it yourself</h2>
      <ol>
        <li><a href="/login">Sign in</a>.</li>
        <li>Open <b>Settings</b> and find <b>Your data</b>.</li>
        <li>Press <b>Download</b> first if you want a copy of your posts and ideas (video files are not in it).</li>
        <li>Press <b>Delete my account</b> and confirm.</li>
      </ol>
      <p>Your posts, settings, voice and connected accounts are deleted for good. Posts already on the platforms stay there; delete them on each platform.</p>
      <h2>Only disconnect one platform</h2>
      <p>Open <b>Accounts</b> and press <b>Disconnect</b>. You can also remove our access in that platform's own settings.</p>
      <h2>Ask us instead</h2>
      <p>Write to <Contact /> from your account's email. We delete your data within 7 days and reply when it's done.</p>
    </>
  );
}

const PAGES = { privacy: Privacy, terms: Terms, "delete-data": DeleteData };

export function NewLegalPage({ which }: { which: LegalPageId }): ReactNode {
  const Page = PAGES[which];
  return (
    <div className="wrap legal-page" data-page={which}>
      <article>
        <Page />
        <p className="small">Last updated {UPDATED}.</p>
        <nav className="small legal-links" aria-label="Legal">
          <a href="/">Back to Let's Go Social</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/delete-data">Delete your data</a>
        </nav>
      </article>
    </div>
  );
}
