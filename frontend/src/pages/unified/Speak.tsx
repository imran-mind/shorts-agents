// E47 S47.3 (#169): say the idea; the words are added to the end of the box. The sound is not kept anywhere.
import { useEffect, useRef, useState } from "react";
import { postAudio } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { clock, encodeWav, level, resample } from "../../lib/wav.ts";

const MAX_SECONDS = 120;
const RATE = 16_000;
const NO_MIC = "We can't use your microphone. Allow it in the browser, or type your idea.";

export function Speak({ onText }: { onText: (text: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [wave, setWave] = useState<number[]>([]);
  const [error, setError] = useState("");
  const finish = useRef<((keep: boolean) => void) | null>(null);
  useEffect(() => () => finish.current?.(false), []);

  const start = async () => {
    setError("");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setError(NO_MIC);
    }
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let samples = 0;
    finish.current = (keep) => {
      finish.current = null;
      node.disconnect();
      src.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      setRecording(false);
      if (!keep || !chunks.length) return;
      setBusy(true);
      postAudio<{ text: string }>("/api/app/speech", encodeWav(resample(chunks, ctx.sampleRate, RATE), RATE))
        .then((r) => onText(r.text), (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
        .finally(() => setBusy(false));
    };
    node.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0));
      chunks.push(d);
      samples += d.length;
      setSeconds(samples / ctx.sampleRate);
      setWave((w) => [...w.slice(-39), level(d)]);
      if (samples / ctx.sampleRate >= MAX_SECONDS) finish.current?.(true);
    };
    src.connect(node);
    node.connect(ctx.destination); // writes nothing to its output, so nothing is played back
    setSeconds(0);
    setWave([]);
    setRecording(true);
  };

  return (
    <div id="c-speech">
      {recording ? (
        <>
          <div className="urowset uspeak">
            <button type="button" aria-label="Cancel recording" onClick={() => finish.current?.(false)}>
              Cancel
            </button>
            <span className="uwave" aria-hidden="true">
              {wave.map((v, i) => (
                <i key={i} style={{ height: `${Math.max(2, Math.min(32, v * 96))}px` }} />
              ))}
            </span>
            <span>{clock(seconds)}</span>
            <button type="button" className="main" aria-label="Done speaking" onClick={() => finish.current?.(true)}>
              ✓
            </button>
          </div>
          <p className="small">Speak in your own language. Press the tick when you finish.</p>
        </>
      ) : (
        <Button busy={busy} busyLabel="Writing your words…" action={start}>
          Speak
        </Button>
      )}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
