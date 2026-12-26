// E46 S46.1 (#162): the new app's sign-in screen: the promise, sign in, and a silent sample of one week.
// The sample is a drawn stand-in until the owner gives the real video.
import { useEffect, useState } from "react";
import { SiteFrame } from "../landing/SiteParts.tsx";
import { LoginForm } from "./LoginPage.tsx";
import "./signin.css";

const LINES = ["3 mistakes new guitar players make", "1. Pressing too hard", "2. Never using a slow beat", "3. Skipping chord changes"];
const WEEK = [["Mon", "Video"], ["Tue", "Carousel"], ["Wed", "Text"], ["Thu", "Photo"], ["Fri", "PDF"]] as const;

function Sample() {
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setLine((l) => (l + 1) % LINES.length), 1500);
    return () => clearInterval(t);
  }, [playing]);
  return (
    <div className="si-sample">
      <p>One line became this week. Press play.</p>
      <div className="si-video" id="si-video" data-playing={playing}>
        <b>{LINES[line]}</b>
      </div>
      <button
        type="button"
        className="btn"
        id="si-play"
        onClick={() => {
          setPlaying(!playing);
          if (playing) setLine(0);
        }}
      >
        {playing ? "Stop the video" : "Play the video"}
      </button>
      <ol className="si-week" aria-label="One week of posts">
        {WEEK.map(([day, type]) => (
          <li key={day}>
            <b>{day}</b>
            <span>{type}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function NewSignIn({ price, google, mode, onSignedIn }: { price: string | null; google: boolean; mode: "login" | "signup"; onSignedIn: () => void }) {
  return (
    <SiteFrame>
      <div className="wrap signin" data-page="login" id="signin">
        <div>
          <h1>One idea in. A week of teaching posts out.</h1>
          <p className="si-who">For coaches and teachers.</p>
          <p>Paste a link or type an idea. Get a video, posts and carousels for YouTube, Instagram, LinkedIn and X.</p>
          {google && (
            <a className="btn si-google" id="si-google" href="/api/auth/google">
              Continue with Google
            </a>
          )}
          {new URLSearchParams(location.search).get("google") === "failed" && (
            <p className="small err" id="si-failed" role="alert">
              Google sign-in did not work. Try again, or use an email code.
            </p>
          )}
          <details className="si-email" open={!google}>
            <summary>Use an email code instead</summary>
            <LoginForm heading="h2" mode={mode} onSignedIn={onSignedIn} />
          </details>
          {price && (
            <p className="small" id="si-price">
              Plans from {price} a month. Cancel in one click. Nothing is posted until you approve it.
            </p>
          )}
          <p className="small">
            <a href="/terms">Terms</a> · <a href="/privacy">Privacy policy</a>
          </p>
        </div>
        <Sample />
      </div>
    </SiteFrame>
  );
}
