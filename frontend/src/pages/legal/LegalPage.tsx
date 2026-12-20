// Privacy policy and terms (E17): public pages, readable without signing in. Approved by the owner on 9 December 2026.
import type { ReactNode } from "react";
import type { LegalPageId } from "../../lib/legal.ts";

const UPDATED = "19 December 2026";

// Google's required links for an app that uses YouTube API Services (verification and the YouTube API audit).
const YOUTUBE_TERMS = "https://www.youtube.com/t/terms";
const GOOGLE_PRIVACY = "https://policies.google.com/privacy";
const GOOGLE_PERMISSIONS = "https://myaccount.google.com/permissions";
const GOOGLE_USER_DATA_POLICY = "https://developers.google.com/terms/api-services-user-data-policy";

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">{children}</a>
);

function Privacy(): ReactNode {
  return (
    <>
      <h1>Privacy policy</h1>
      <h2>What we keep</h2>
      <ul>
        <li><b>Your email address</b>, to send you login codes and to know which videos and settings are yours.</li>
        <li>
          <b>Your keys</b> (YouTube app, Claude or OpenAI, the Google voice, Fish Audio or Sarvam, fal.ai, Telegram), only the ones you add. They are stored encrypted, shown back to you
          only masked, and used only for your own videos. Nobody else's videos ever use them.
        </li>
        <li><b>Your channel profile and settings</b>: name, niche, audience, schedule, and the ideas you add.</li>
        <li><b>Your videos' records</b>: scripts, costs and results. The video files themselves are deleted a day after they're done.</li>
        <li>When you connect YouTube, a <b>YouTube login token</b> for your channel, stored encrypted in our database.</li>
        <li>
          If you clone your voice, only <b>the id of your cloned voice</b> at the provider you picked (Fish Audio or Sarvam), and when you agreed to it.
          The recording itself is never saved here.
        </li>
      </ul>
      <h2>YouTube</h2>
      <p>
        Let's Go Social uses <b>YouTube API Services</b>. By connecting your channel you agree to the{" "}
        <Out href={YOUTUBE_TERMS}>YouTube Terms of Service</Out>, and Google handles your data under the <Out href={GOOGLE_PRIVACY}>Google Privacy Policy</Out>.
      </p>
      <ul>
        <li>
          <b>What we read:</b> your channel's name, handle, picture and subscriber count; your Shorts' titles and view counts (to learn what works on your
          channel); and your videos' results, such as views, likes, shares and how much of a video people watch (YouTube Analytics).
        </li>
        <li>
          <b>What we do on your channel:</b> upload the videos you approve, with their thumbnail. Nothing is published without your approval. We never edit or
          delete your videos, and we don't read or post comments.
        </li>
        <li>
          <b>What we keep:</b> the YouTube login token (so the service can work while you're away), your channel profile, and each video's results. We don't sell this
          data or use it for ads.
        </li>
        <li>
          <b>Who we share it with:</b> only the AI you pick (Anthropic's Claude, OpenAI or Google Gemini). It gets your channel's name and description, your Shorts' titles and
          your videos' results, to choose topics and improve your next scripts.
        </li>
        <li>
          <b>Stop it any time:</b> press Disconnect on your Profile, or remove Let's Go Social's access in your <Out href={GOOGLE_PERMISSIONS}>Google account
          permissions</Out>. Either one ends our access; the token is deleted, and the rest of your YouTube data is deleted with your account or on request
          within 30 days.
        </li>
      </ul>
      <p>
        Let's Go Social's use of information received from Google APIs adheres to the{" "}
        <Out href={GOOGLE_USER_DATA_POLICY}>Google API Services User Data Policy</Out>, including the Limited Use requirements.
      </p>
      <h2>What we send elsewhere</h2>
      <p>
        To make your videos, your scripts and prompts go to the AI you pick (Anthropic's Claude, OpenAI or Google Gemini), the voice text to Google, Fish Audio or Sarvam (the
        voice you pick, with your own key), the picture descriptions to fal.ai if you use the AI Faceless Story template, and your videos to your own YouTube channel and Telegram. Each of those services bills you on your own account and handles the data
        under its own privacy policy.
      </p>
      <h2>Your voice</h2>
      <p>
        Cloning is your choice, and only for your own voice. You read a short paragraph in your browser; the recording is sent once to
        the provider you picked, with your own key, to make a private voice used only for your videos, and is then dropped. Remove my
        voice (Profile → Audio settings) deletes the cloned voice at the provider. The provider handles the recording under its own
        privacy policy.
      </p>
      <h2>What we don't do</h2>
      <p>We don't sell your data, show ads, or share your email. We don't post to your channel without your approval, and we don't read or post comments.</p>
      <h2>Deleting your account</h2>
      <p>
        Remove your keys any time in Set up, and disconnect YouTube in your Google account settings. To delete your account and everything
        kept for it, email the owner of this service (the address your login codes come from).
      </p>
    </>
  );
}

function Terms(): ReactNode {
  return (
    <>
      <h1>Terms of use</h1>
      <h2>The service</h2>
      <p>
        Let's Go Social researches, writes and renders short videos for your YouTube channel, then waits for your approval. It runs on a shared server: videos are
        made one at a time, and each account can make a limited number of new videos a day.
      </p>
      <h2>Your accounts and costs</h2>
      <p>
        The AI, voice, YouTube and Telegram accounts you connect are yours, and so are their terms: you agree to follow the terms of each service you
        connect, including the <Out href={YOUTUBE_TERMS}>YouTube Terms of Service</Out>.
      </p>
      <h2>Your content</h2>
      <p>
        You decide what is published, and you are responsible for it. Check every video before you approve it: AI can make mistakes even after the fact
        check. Don't use the service to copy other creators' work or to make misleading, hateful or illegal content.
      </p>
      <h2>No guarantee</h2>
      <p>
        The service is provided as it is, without a promise that it is always available or error-free. We may limit or close an account that misuses it, and
        may change these terms; the date below shows the latest version.
      </p>
    </>
  );
}

export function LegalPage({ which }: { which: LegalPageId }): ReactNode {
  return (
    <div className="wrap legal-page" data-page={which}>
      <article>
        {which === "privacy" ? <Privacy /> : <Terms />}
        <p className="small">Last updated {UPDATED}.</p>
        <nav className="small legal-links" aria-label="Legal">
          <a href="/">Back to Let's Go Social</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
        </nav>
      </article>
    </div>
  );
}
