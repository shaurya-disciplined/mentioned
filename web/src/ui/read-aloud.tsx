import { useCallback, useEffect, useRef, useState } from "react";
import type { Language } from "@mentioned/core/store";
import { useScreenServices } from "../screens/services";
import { Button } from "./button";
import { Notice } from "./notice";

export const READ_ALOUD_LABEL = "Read it to me";
export const READ_ALOUD_STOP_LABEL = "Stop";
export const READ_ALOUD_BUSY_TEXT = "Voice is busy, read on screen";

/** The slice of an audio element that playback needs, so tests can fake it. */
export interface SpokenAudio {
  src: string;
  onended: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  play: () => Promise<void> | void;
  pause: () => void;
}

export interface ReadAloudButtonProps {
  language: Language;
  /** Builds the spoken text at click time from what is on screen. */
  buildText: (language: Language) => string;
  testId?: string;
  audioFactory?: () => SpokenAudio;
}

type Phase = "idle" | "working" | "speaking";

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// One playback at a time across the whole app: starting a new one stops the old one.
let stopCurrent: (() => void) | null = null;

export function ReadAloudButton({ language, buildText, testId, audioFactory }: ReadAloudButtonProps) {
  const { api } = useScreenServices();
  const [phase, setPhase] = useState<Phase>("idle");
  const [busy, setBusy] = useState(false);
  const runRef = useRef<{ stop: () => void } | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      runRef.current?.stop();
    };
  }, []);

  const stop = useCallback(() => {
    runRef.current?.stop();
  }, []);

  const start = useCallback(async () => {
    stopCurrent?.();
    setBusy(false);
    setPhase("working");

    let cancelled = false;
    let url: string | null = null;
    // Created inside the tap so the browser counts the later play() as user-started.
    const audio: SpokenAudio = audioFactory ? audioFactory() : (new Audio() as unknown as SpokenAudio);

    const finish = (failed: boolean) => {
      if (stopCurrent === stopThis) stopCurrent = null;
      if (runRef.current?.stop === stopThis) runRef.current = null;
      cancelled = true;
      try {
        audio.pause();
      } catch {
        // Nothing to pause.
      }
      audio.onended = null;
      audio.onerror = null;
      if (url) URL.revokeObjectURL(url);
      url = null;
      if (!mounted.current) return;
      setPhase("idle");
      if (failed) setBusy(true);
    };
    const stopThis = () => finish(false);
    stopCurrent = stopThis;
    runRef.current = { stop: stopThis };

    try {
      const statusResult = await api.status();
      if (cancelled) return;
      if (!statusResult.ok || !statusResult.data.voice) return finish(true);
      const spoken = await api.voice({ language, text: buildText(language) });
      if (cancelled) return;
      if (!spoken.ok) return finish(true);
      const bytes = decodeBase64(spoken.data.audioBase64);
      url = URL.createObjectURL(new Blob([bytes], { type: spoken.data.mimeType }));
      audio.src = url;
      audio.onended = () => finish(false);
      audio.onerror = () => finish(true);
      const played = audio.play();
      if (played && typeof played.then === "function") await played;
      if (cancelled) return;
      if (mounted.current) setPhase("speaking");
    } catch {
      if (!cancelled) finish(true);
    }
  }, [api, audioFactory, buildText, language]);

  const active = phase !== "idle";
  return (
    <div className="visit-col" style={{ gap: "var(--space-2)" }}>
      <div className="visit-row">
        <Button
          className={`${active ? "button-primary" : "button-subtle"}${phase === "working" ? " is-working" : ""}`}
          data-testid={testId}
          onClick={() => (active ? stop() : void start())}
        >
          {active ? READ_ALOUD_STOP_LABEL : READ_ALOUD_LABEL}
        </Button>
      </div>
      {busy ? <Notice>{READ_ALOUD_BUSY_TEXT}</Notice> : null}
    </div>
  );
}
