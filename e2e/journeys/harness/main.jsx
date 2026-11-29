/* global document */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAudioController } from "../../../web/src/audio";

function AudioHarness() {
  const [mode, setMode] = useState("visit");
  const [language, setLanguage] = useState("hinglish");
  const { state, controller } = useAudioController({
    mode,
    language,
    store: undefined,
  });

  const start = () => {
    void controller.start({
      mode,
      language,
      ownerKind: mode === "session" ? "therapy" : mode === "tell" ? "tell" : "visit",
      userMedicineNames: ["Dolo 650", "Metformin 500"],
    });
  };

  const onFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void controller.transcribeUpload(file, {
      language,
      ownerKind: "visit",
      userMedicineNames: ["Dolo 650", "Metformin 500"],
    });
  };

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: "640px", margin: "1rem auto", padding: "1rem" }}>
      <h1>Audio Pipeline Harness</h1>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <select aria-label="Mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="visit">visit</option>
          <option value="tell">tell</option>
          <option value="session">session</option>
        </select>
        <select aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="hinglish">hinglish</option>
          <option value="en">en</option>
          <option value="hi">hi</option>
        </select>
        <button type="button" onClick={start}>Start recording</button>
        <button type="button" onClick={() => void controller.pause()}>Pause</button>
        <button type="button" onClick={() => void controller.resume()}>Resume</button>
        <button type="button" onClick={() => void controller.stop()}>Stop recording</button>
        <button type="button" onClick={() => void controller.cancel()}>Cancel</button>
        <button type="button" onClick={() => void controller.retryFailedLiveChunks()}>Retry live gaps</button>
        <button type="button" onClick={() => void controller.retryFullPass()}>Retry full pass</button>
      </div>
      <div style={{ marginBottom: "1rem" }}>
        <label htmlFor="upload-audio">Upload audio file: </label>
        <input id="upload-audio" type="file" accept="audio/*" onChange={onFileChange} />
      </div>
      <div data-testid="status">{state.status}</div>
      <div data-testid="full-pass-status">{state.fullPassStatus}</div>
      <div data-testid="elapsed-ms">{String(state.elapsedMs)}</div>
      <div data-testid="level">{state.level.toFixed(4)}</div>
      <pre data-testid="track-settings">{JSON.stringify(state.appliedTrackSettings)}</pre>
      <div data-testid="live-chunk-count">
        {String(state.liveChunks.filter((c) => c.status === "done").length)}
      </div>
      <p data-testid="live-transcript">{state.liveTranscript}</p>
      <pre data-testid="full-transcript">{JSON.stringify(state.fullPassResult?.segments ?? [])}</pre>
      <pre data-testid="missing-parts">{JSON.stringify(state.fullPassResult?.missingParts ?? [])}</pre>
      {state.error ? <p data-testid="error">{`${state.error.code}: ${state.error.message}`}</p> : null}
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing harness root");

createRoot(root).render(
  <StrictMode>
    <AudioHarness />
  </StrictMode>,
);
