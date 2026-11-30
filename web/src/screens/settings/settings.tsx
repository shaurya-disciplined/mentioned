import { useState } from "react";
import type { Language } from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { Fieldset, RadioChoice, Choice } from "../../ui/field";
import { Screen } from "../../ui/screen";
import { useStoreQuery } from "../../store";
import { resetTellSession } from "../body/tell-session";
import { resetMindSession } from "../mind/mind-session";
import { resetTherapyPrepCache } from "../mind/therapy-logic";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";

const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "hinglish", label: "Hinglish" },
];

type Pending = "delete" | "fresh" | "sample" | null;

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

export function SettingsScreen() {
  const { store, api, now } = useScreenServices();
  const settings = useStoreQuery("settings", (current) => current.getSettings(), store);
  const meta = useStoreQuery("settings-meta", (current) => current.getMeta(), store);
  const status = useStoreQuery("api-status", async () => api.status(), store);
  const [pending, setPending] = useState<Pending>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  async function patch(partial: { language?: Language; voiceEnabled?: boolean; clashCheckEnabled?: boolean }) {
    setNotice(null);
    await store.updateSettings(partial, now());
  }

  async function runPending() {
    const action = pending;
    setPending(null);
    if (!action) return;
    if (action === "delete") {
      await store.deleteEverything({ now: now() });
      resetTellSession();
      resetMindSession();
      resetTherapyPrepCache();
      setNotice("Done. Every health record and stored audio was removed, and settings are back to the defaults.");
      return;
    }
    if (action === "fresh") {
      await store.startFresh({ now: now() });
      resetTellSession();
      resetMindSession();
      resetTherapyPrepCache();
      setNotice("Done. Health records and stored audio were removed. Your settings stayed.");
      return;
    }
    await store.restoreSample({ now: now() });
    resetTellSession();
    resetMindSession();
    resetTherapyPrepCache();
    setNotice("Done. What was stored was replaced with the made-up sample.");
  }

  const current = settings.data;

  return (
    <Screen title="Settings">
      <div className="stack">
        {settings.loading && !current ? <p role="status">Loading your settings.</p> : null}
        {settings.error ? <p role="alert">{settings.error.message}</p> : null}
        {meta.data ? <SampleNotice lifecycle={meta.data.lifecycle} /> : null}
        {notice ? <p role="status">{notice}</p> : null}
        {current ? (
          <Card>
            <div className="stack">
              <Fieldset legend="Language">
                {LANGUAGES.map((language) => (
                  <RadioChoice
                    key={language.value}
                    name="language"
                    value={language.value}
                    current={current.language}
                    label={language.label}
                    onChange={(value) => {
                      if (value === "en" || value === "hi" || value === "hinglish") {
                        void patch({ language: value });
                      }
                    }}
                  />
                ))}
              </Fieldset>
              <Choice
                id="voice-enabled"
                label="Speak questions when voice is available"
                checked={current.voiceEnabled}
                onChange={(voiceEnabled) => void patch({ voiceEnabled })}
              />
              <p role="status">{voiceLine(status.data, status.error?.message)}</p>
              <Choice
                id="clash-enabled"
                label="Check medicine clashes"
                checked={current.clashCheckEnabled}
                onChange={(clashCheckEnabled) => void patch({ clashCheckEnabled })}
              />
            </div>
          </Card>
        ) : null}
        <Card>
          <div className="stack">
            <h2>Your data</h2>
            <p>A download contains your records and settings as JSON. Stored audio is not included.</p>
            {exportError ? <p role="alert">{exportError}</p> : null}
            <div className="row">
              <Button
                onClick={() => {
                  setExportError(null);
                  void store
                    .exportJson({ now: now() })
                    .then((json) => downloadJson("mentioned-export.json", json))
                    .catch((err: unknown) => {
                      setExportError(err instanceof Error ? err.message : "The export could not be made.");
                    });
                }}
              >
                Export
              </Button>
              <Button onClick={() => setPending("fresh")}>Start fresh</Button>
              <Button className="button-danger" onClick={() => setPending("delete")}>
                Delete everything
              </Button>
              <Button onClick={() => setPending("sample")}>Restore sample</Button>
            </div>
          </div>
        </Card>
        {pending === "fresh" ? (
          <ConfirmPanel
            title="Start fresh"
            body="This removes every health record and stored audio. Your settings stay. The made-up sample does not come back on its own."
            confirmLabel="Start fresh"
            onConfirm={() => void runPending()}
            onCancel={() => setPending(null)}
          />
        ) : null}
        {pending === "delete" ? (
          <ConfirmPanel
            title="Delete everything"
            body="This removes every health record and stored audio, and resets settings to the defaults. The made-up sample does not come back on its own."
            confirmLabel="Delete everything"
            onConfirm={() => void runPending()}
            onCancel={() => setPending(null)}
          />
        ) : null}
        {pending === "sample" ? (
          <ConfirmPanel
            title="Restore sample"
            body="This replaces the records in this browser with a made-up sample. What you have stored now will be removed."
            confirmLabel="Restore sample"
            onConfirm={() => void runPending()}
            onCancel={() => setPending(null)}
          />
        ) : null}
        <Card>
          <div className="stack">
            <h2>About</h2>
            <p role="status">{aiLine(status.data, status.error?.message)}</p>
            <Button onClick={() => status.reload()}>Check again</Button>
            <p>Your records stay in this browser. Audio and text are sent to our server to be processed by third-party AI models. The server stores and logs no content. Research lookups send only search terms to PubMed and Europe PMC.</p>
            <p>Mentioned is for adults 18 and older.</p>
            <p>The doctor's judgement comes first.</p>
          </div>
        </Card>
      </div>
    </Screen>
  );
}

function aiLine(
  result: { ok: true; data: { ai: boolean; voice: boolean } } | { ok: false; error: { message: string } } | undefined,
  failure: string | undefined,
): string {
  if (failure) return failure;
  if (!result) return "Checking whether AI is available.";
  if (!result.ok) return result.error.message;
  return result.data.ai ? "AI is available." : "AI is not available right now.";
}

function voiceLine(
  result: { ok: true; data: { ai: boolean; voice: boolean } } | { ok: false; error: { message: string } } | undefined,
  failure: string | undefined,
): string {
  if (failure || !result || !result.ok) return "Voice is not available. Questions stay on screen as text.";
  return result.data.voice
    ? "Voice is available."
    : "Voice is not available. Questions stay on screen as text.";
}
