# `web/src/audio/`

Voice capture, resampling, chunking, MP3 segmentation, local persistence, and upload transcription for Mentioned.

- **Framework-free controller**: [`createAudioController`](./controller.ts)
- **React hook**: [`useAudioController`](./use-audio-controller.ts)

## Audio formats & encoder licence

- **Live STT chunks** (`/api/stt/live`): 16 kHz mono 16-bit PCM WAV, ~6–8 s chunks cut at pauses (hard cap 12 s, strictly within the 15 s / 488,192 B contract limit). Silent chunks are skipped for live STT but retained in the recording.
- **Full-pass & uploads** (`/api/stt/full`): 16 kHz mono 64 kbps MP3 segments encoded in a dedicated same-origin Web Worker (`mp3-worker.ts`), cut at pauses near 120 s (max 165 s, strictly within the 180 s / 2,160,000 B contract limit).
- **MP3 encoder**: [`@breezystack/lamejs`](https://github.com/shijinyu/lamejs) v1.2.7 (`LGPL-3.0` — pure JavaScript LAME port, zero runtime dependencies, no WASM required under strict CSP `script-src 'self'`).
- **CSP compliance**: Both the AudioWorklet (`capture-worklet.ts`) and MP3 encoder Web Worker (`mp3-worker.ts`) are bundled as same-origin `/assets/*.js` scripts compatible with `worker-src 'self'` and `script-src 'self'`.

## Usage by screen

### 1. Tell (Body symptom / note dictation)

`mode: "tell"` enables echo cancellation, noise suppression, and auto-gain control, and keeps `enableFullPass: false` by default for fast voice-to-text turns.

```tsx
import { useAudioController } from "../../audio";

function TellMic({ language, medicineNames }: { language: "en" | "hi" | "hinglish"; medicineNames: string[] }) {
  const { state, controller } = useAudioController({ mode: "tell", language });

  return (
    <div>
      <button onClick={() => void controller.start({ mode: "tell", language, userMedicineNames: medicineNames })}>
        Speak
      </button>
      <button onClick={() => void controller.stop()}>Done</button>
      <p>Level: {Math.round(state.level * 100)}%</p>
      <p>{state.liveTranscript}</p>
      {state.liveFailedCount > 0 && (
        <button onClick={() => void controller.retryFailedLiveChunks()}>Retry missed audio</button>
      )}
    </div>
  );
}
```

### 2. Visit (Doctor visit recording & recovery after reload)

`mode: "visit"` explicitly turns **off** echo cancellation, noise suppression, and auto-gain control (and exposes `state.appliedTrackSettings`), persists 15 s PCM blocks to IndexedDB via `HealthStore`, streams live chunks, and runs the speaker-labelled MP3 full pass on `stop()`. Leaving the screen releases the microphone/workers/network and flushes recorded audio without deleting it; only `controller.cancel()` deletes persisted audio.

To survive reloads or failed uploads:
1. Save `visit.audioId = state.recordingId` onto the `VisitRecord` via `store.putVisit(...)` once recording starts (`state.recordingId` is set as soon as `start()` succeeds).
2. On screen mount (when `visit.audioId` is present or not yet saved), call `controller.listRecoverableRecordings(visitId, "visit")` (or `listRecoverableRecordings(store, visitId, "visit")`) to find persisted recordings for that visit, then `await controller.recoverRecording(summary.recordingId)` and `await controller.retryFullPass()`.

```tsx
import { useEffect } from "react";
import { useAudioController } from "../../audio";

function VisitRecorder({ visitId, language, medicineNames }: { visitId: string; language: "en" | "hi" | "hinglish"; medicineNames: string[] }) {
  const { state, controller } = useAudioController({ mode: "visit", language });

  useEffect(() => {
    void (async () => {
      const saved = await controller.listRecoverableRecordings(visitId, "visit");
      const latest = saved[0];
      if (latest && latest.hasPendingFullPass) {
        await controller.recoverRecording(latest.recordingId);
      }
    })();
  }, [controller, visitId]);

  const handleStop = async () => {
    const result = await controller.stop();
    if (result) {
      // result.transcript passes the contract fullStt schema (up to 20 min).
      // result.missingParts lists any segment ranges that failed after retries.
    }
  };

  return (
    <div>
      <button onClick={() => void controller.start({ mode: "visit", ownerKind: "visit", ownerId: visitId, language, userMedicineNames: medicineNames })}>
        Record visit
      </button>
      <button onClick={() => void controller.pause()}>Pause</button>
      <button onClick={() => void controller.resume()}>Resume</button>
      <button onClick={() => void handleStop()}>Finish visit</button>
      <button onClick={() => void controller.cancel()}>Discard</button>
      {state.fullPassStatus === "partial" && (
        <button onClick={() => void controller.retryFullPass()}>Retry missing parts</button>
      )}
    </div>
  );
}
```

### 3. Session (Therapy session recording)

`mode: "session"` uses the same raw two-speaker capture settings as `visit` and stores audio under `ownerKind: "therapy"`.

```tsx
const { state, controller } = useAudioController({ mode: "session", language });

await controller.start({
  mode: "session",
  ownerKind: "therapy",
  ownerId: sessionId,
  language,
  userMedicineNames: medicineNames,
});
```

### 4. Upload (Existing audio file)

`transcribeUpload` decodes any browser-supported file (`m4a`, `mp3`, `wav`, `webm`, `ogg`), mixes to mono, resamples to 16 kHz, encodes new MP3 segments in the Web Worker, and runs the same full-pass path. Original file bytes never leave the browser.

```tsx
import { useAudioController } from "../../audio";

function UploadAudio({ language }: { language: "en" | "hi" | "hinglish" }) {
  const { state, controller } = useAudioController({ language });

  const onFile = async (file: File) => {
    const result = await controller.transcribeUpload(file, {
      language,
      ownerKind: "visit",
    });
    if (!result && state.error) {
      // Typed error: unsupported_format | empty_file | too_long | file_too_large
    }
  };

  return <input type="file" accept="audio/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />;
}
```
