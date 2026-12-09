// Privacy policy and terms (E17): public pages, readable without signing in. A starting draft for the owner to review.
import type { ReactNode } from "react";
import type { LegalPageId } from "../../lib/legal.ts";

const UPDATED = "9 December 2026";

function Privacy(): ReactNode {
  return (
    <>
      <h1>Privacy policy</h1>
      <h2>What we keep</h2>
      <ul>
        <li><b>Your email address</b>, to send you login codes and to know which videos and settings are yours.</li>
        <li>
          <b>Your keys</b> (YouTube app, Claude or OpenAI, the Google voice, Fish Audio or Sarvam, Telegram), only the ones you add. They are stored encrypted, shown back to you
          only masked, and used only for your own videos. Nobody else's videos ever use them.
        </li>
        <li><b>Your channel profile and settings</b>: name, niche, audience, schedule, and the ideas you add.</li>
        <li><b>Your videos' records</b>: scripts, costs and results. The video files themselves are deleted a day after they're done.</li>
        <li>When you connect YouTube, a <b>YouTube login token</b> for your channel, kept in your own folder on the server.</li>
        <li>
          If you clone your voice, only <b>the id of your cloned voice</b> at the provider you picked (Fish Audio or Sarvam), and when you agreed to it.
          The recording itself is never saved here.
        </li>
      </ul>
      <h2>What we send elsewhere</h2>
      <p>
        To make your videos, your scripts and prompts go to the AI you pick (Anthropic's Claude or OpenAI), the voice text to Google, Fish Audio or Sarvam (the
        voice you pick, with your own key), and your videos to your own YouTube channel and Telegram. Each of those services bills you on your own account and handles the data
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
      <p>We don't sell your data, show ads, or share your email. We don't post to your channel or reply to comments without your approval.</p>
      <h2>Deleting your account</h2>
      <p>
        Remove your keys any time in Profile → Connections, and disconnect YouTube in your Google account settings. To delete your account and everything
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
        Shorts Agent researches, writes and renders short videos for your YouTube channel, then waits for your approval. It runs on a shared server: videos are
        made one at a time, and each account can make a limited number of new videos a day.
      </p>
      <h2>Your accounts and costs</h2>
      <p>
        You bring your own keys. The AI, voice, YouTube and Telegram accounts are yours, and so are their costs and terms: you agree to follow the terms of
        each service you connect, including YouTube's.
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
    <main className="legal band" data-page={which}>
      <article className="panel">
        <p className="small draft" id="legal-draft">Draft: to be reviewed by the owner before the service opens to the public.</p>
        {which === "privacy" ? <Privacy /> : <Terms />}
        <p className="small">Last updated {UPDATED}.</p>
        <nav className="small legal-links" aria-label="Legal">
          <a href="#/">Back to Shorts Agent</a> · <a href="#/privacy">Privacy</a> · <a href="#/terms">Terms</a>
        </nav>
      </article>
    </main>
  );
}
