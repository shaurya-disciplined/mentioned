import { useState } from "react";
import type { Language } from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { Fieldset, RadioChoice, Choice } from "../../ui/field";
import { useStoreQuery } from "../../store";
import { resetTellSession } from "../body/tell-session";
import { resetMindSession } from "../mind/mind-session";
import { resetTherapyPrepCache } from "../mind/therapy-logic";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import "./settings.css";

const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "hinglish", label: "Hinglish" },
];

type Action = "delete" | "fresh" | "sample";
type Pending = Action | null;

const CONFIRM: Record<Action, { title: string; body: string }> = {
  fresh: {
    title: "Start fresh",
    body: "Removes every health record and stored audio. Your settings stay. The made-up sample does not come back on its own.",
  },
  delete: {
    title: "Delete everything",
    body: "Removes every health record and stored audio, and resets settings to the defaults. The made-up sample does not come back on its own.",
  },
  sample: {
    title: "Restore sample",
    body: "Replaces your records with a made-up sample. What you have stored now will be removed.",
  },
};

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
      setNotice("Everything was removed and settings are back to the defaults.");
      return;
    }
    if (action === "fresh") {
      await store.startFresh({ now: now() });
      resetTellSession();
      resetMindSession();
      resetTherapyPrepCache();
      setNotice("Records and audio were removed. Your settings stayed.");
      return;
    }
    await store.restoreSample({ now: now() });
    resetTellSession();
    resetMindSession();
    resetTherapyPrepCache();
    setNotice("Your records were replaced with the made-up sample.");
  }

  const current = settings.data;

  return (
    <section className="screen settings">
      <header className="screen-open">
        <h1>Settings</h1>
      </header>
      {settings.loading && !current ? <p className="working" role="status">Loading your settings.</p> : null}
      {settings.error ? <p role="alert">{settings.error.message}</p> : null}
      {meta.data ? <SampleNotice lifecycle={meta.data.lifecycle} /> : null}
      <Card className="settings-card">
        {current ? (
          <>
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
            <div className="settings-toggle">
              <Choice
                id="voice-enabled"
                label="Speak questions"
                checked={current.voiceEnabled}
                onChange={(voiceEnabled) => void patch({ voiceEnabled })}
              />
              <p className="settings-note" role="status">
                {voiceLine(status.data, status.error?.message)}
              </p>
            </div>
            <div className="settings-toggle">
              <Choice
                id="clash-enabled"
                label="Check medicine clashes"
                checked={current.clashCheckEnabled}
                onChange={(clashCheckEnabled) => void patch({ clashCheckEnabled })}
              />
            </div>
          </>
        ) : null}
        <div className="settings-line">
          <p role="status">{aiLine(status.data, status.error?.message)}</p>
          <Button onClick={() => status.reload()}>Check again</Button>
        </div>
      </Card>

      <h2>Privacy</h2>
      <Card className="settings-card">
        <dl className="settings-facts">
          <div>
            <dt>Your records</dt>
            <dd>Stay in this browser</dd>
          </div>
          <div>
            <dt>Audio and text</dt>
            <dd>Sent through our server to third-party AI models</dd>
          </div>
          <div>
            <dt>Our server</dt>
            <dd>Stores and logs no content</dd>
          </div>
          <div>
            <dt>Research lookups</dt>
            <dd>Send only search terms to PubMed and Europe PMC</dd>
          </div>
        </dl>
      </Card>

      <h2>Your data</h2>
      <Card className="settings-card">
        <div className="settings-line settings-press">
          <Button
            aria-describedby="export-note"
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
          <p id="export-note" className="settings-note">
            JSON. Stored audio is not included.
          </p>
        </div>
        {exportError ? <p role="alert">{exportError}</p> : null}
        <div className="settings-line settings-press">
          <Button onClick={() => setPending("sample")}>Restore sample</Button>
        </div>
        <div className="settings-line settings-press">
          <Button onClick={() => setPending("fresh")}>Start fresh</Button>
        </div>
        <div className="settings-line settings-press">
          <Button className="button-danger" onClick={() => setPending("delete")}>
            Delete everything
          </Button>
        </div>
      </Card>
      {pending ? (
        <ConfirmPanel
          key={pending}
          title={CONFIRM[pending].title}
          body={CONFIRM[pending].body}
          confirmLabel={CONFIRM[pending].title}
          onConfirm={() => void runPending()}
          onCancel={() => setPending(null)}
        />
      ) : null}
      {notice ? (
        <p className="settings-done" role="status">
          {notice}
        </p>
      ) : null}

      <footer className="settings-foot">
        <p>The doctor's judgement comes first.</p>
        <p>Mentioned is for adults 18 and older.</p>
      </footer>
    </section>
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
  if (failure || !result || !result.ok) return "Voice is not available. Questions stay as text.";
  return result.data.voice
    ? "Voice is available."
    : "Voice is not available. Questions stay as text.";
}
