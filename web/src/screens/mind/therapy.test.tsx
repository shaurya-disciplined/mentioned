import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TaskRequestOf } from "@mentioned/core/contract";
import { createMedicineRecord } from "@mentioned/core/store";
import { describe, expect, it, vi } from "vitest";
import {
  encodePcmToMp3,
  type CaptureDependencies,
  type CaptureWorkletNodeLike,
} from "../../audio";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen, sampleStore } from "../test-utils";
import { dayLabel } from "../body/format";
import { TherapyScreen } from "./therapy";
import { resetTherapyPrepCache } from "./therapy-logic";

function createFakeCaptureDeps(): {
  captureDeps: CaptureDependencies;
  triggerWorkletPcm: (samples: Float32Array) => void;
} {
  let activePort: CaptureWorkletNodeLike["port"] | null = null;
  const captureDeps: CaptureDependencies = {
    isSecureContext: () => true,
    getUserMedia: async () => {
      const fakeTrack = {
        kind: "audio",
        readyState: "live",
        stop: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        getSettings: () => ({
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: 16_000,
          channelCount: 1,
        }),
      } as unknown as MediaStreamTrack;
      return {
        getTracks: () => [fakeTrack],
        getAudioTracks: () => [fakeTrack],
      } as unknown as MediaStream;
    },
    createAudioContext: () =>
      ({
        sampleRate: 16_000,
        state: "running",
        resume: async () => undefined,
        close: async () => undefined,
        audioWorklet: { addModule: async () => undefined },
      }) as unknown as AudioContext,
    createWorkletNode: () => {
      const node: CaptureWorkletNodeLike = {
        port: {
          onmessage: null,
          postMessage: (msg: unknown) => {
            if (typeof msg === "object" && msg !== null && (msg as { type?: string }).type === "stop") {
              node.port.onmessage?.({ data: { type: "flushed" } } as MessageEvent);
            }
          },
        },
        connect: () => undefined,
        disconnect: () => undefined,
      };
      activePort = node.port;
      return node;
    },
  };

  return {
    captureDeps,
    triggerWorkletPcm: (samples: Float32Array) => {
      const copy = new Float32Array(samples);
      activePort?.onmessage?.({ data: { type: "pcm", buffer: copy.buffer } } as MessageEvent);
    },
  };
}

const asyncMp3Encode = async (samples: Int16Array, sr?: number, kbps?: number) =>
  encodePcmToMp3(samples, sr, kbps);

function speechSamples(seconds = 1.5): Float32Array {
  const length = Math.floor(16_000 * seconds);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / 16_000);
  }
  return out;
}

describe("therapy prepare and session", () => {
  it("builds prepare brief from Mind check-ins and active medicines without body entries, allows editing/adding topics, and persists with session", async () => {
    resetTherapyPrepCache();
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putEntry({
      id: "body-secret-1",
      at: NOW,
      kind: "symptom",
      title: "Body knee pain must not be sent to Mind",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await store.putMedicine(
      createMedicineRecord({
        id: "med-active-1",
        phraseAsSaid: "Sertraline 50mg",
        doseAsSaid: "1 tablet",
        timingAsSaid: "morning",
        startedAt: "2026-10-01",
        origin: "user",
        now: NOW,
      }),
    );
    await store.saveMindCheckIn({
      id: "chk-1",
      at: "2026-11-26T10:00:00.000Z",
      mood: "tense",
      themes: ["boundaries"],
      summary: "Late Slack pings kept sleep short.",
      createdAt: NOW,
      updatedAt: NOW,
    });

    const prepRequests: TaskRequestOf<"therapyPrepare">[] = [];
    const api = apiFrom(async (url, init) => {
      if (url === "/api/therapy/prepare") {
        const body = JSON.parse(String(init?.body)) as TaskRequestOf<"therapyPrepare">;
        prepRequests.push(body);
        return jsonResponse(200, {
          bringUp: [{ id: body.itemIds[0]!, text: "Setting a 9:30 pm logoff boundary" }],
          sinceLastSession: [{ id: body.itemIds[1]!, text: "Late Slack pings disrupted sleep" }],
          tried: [{ id: body.itemIds[2]!, text: "Left phone outside the bedroom" }],
        });
      }
      return busyResponse();
    });

    renderScreen(<TherapyScreen store={store} api={api} />, { store, api, section: "mind", path: "/therapy" });
    await user.type(await screen.findByRole("textbox", { name: "Session title" }), "Weekly therapy");
    await user.click(screen.getByRole("button", { name: "Create session" }));

    expect(await screen.findByText("Setting a 9:30 pm logoff boundary")).toBeInTheDocument();
    expect(screen.getByText("Late Slack pings disrupted sleep")).toBeInTheDocument();
    expect(screen.getByText("Left phone outside the bedroom")).toBeInTheDocument();
    expect(
      screen.getByText("Built from your Mind check-ins and current medicine list. What to bring up and your own topics stay as your session checklist."),
    ).toBeInTheDocument();

    // Privacy: Body entries/visits/allergies are excluded, while check-ins and active medicines are sent
    expect(prepRequests).toHaveLength(1);
    expect(prepRequests[0]?.history.entries).toEqual([]);
    expect(prepRequests[0]?.history.pastVisits).toEqual([]);
    expect(prepRequests[0]?.history.allergies).toEqual([]);
    expect(prepRequests[0]?.history.checkIns).toHaveLength(1);
    expect(prepRequests[0]?.history.medicines.map((m) => m.name)).toContain("Sertraline 50mg");

    // Refresh brief confirms updated notice copy
    await user.click(screen.getByRole("button", { name: "Refresh brief" }));
    expect(
      await screen.findByText("Brief refreshed from your Mind check-ins and current medicine list. Your own topics were kept."),
    ).toBeInTheDocument();

    // Edit first topic
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    await user.click(editButtons[0]!);
    const editBox = screen.getByRole("textbox", { name: "Edit item" });
    await user.clear(editBox);
    await user.type(editBox, "Keeping a 9 pm logoff boundary");
    await user.click(screen.getByRole("button", { name: "Save edit" }));
    expect(await screen.findByText("Keeping a 9 pm logoff boundary")).toBeInTheDocument();

    // Add custom topic
    await user.type(screen.getByRole("textbox", { name: "Topic" }), "Handling weekend family calls");
    await user.click(screen.getByRole("button", { name: "Add topic" }));
    expect(await screen.findByText("Handling weekend family calls")).toBeInTheDocument();

    // Item 4: Only "What to bring up" and user's own topics are in plannedTopics; other two sections stay brief info only
    const sessions = await store.listTherapySessions();
    const plannedTexts = sessions[0]?.plannedTopics.map((t) => t.text) ?? [];
    expect(plannedTexts).toContain("Keeping a 9 pm logoff boundary");
    expect(plannedTexts).toContain("Handling weekend family calls");
    expect(plannedTexts).not.toContain("Late Slack pings disrupted sleep");
    expect(plannedTexts).not.toContain("Left phone outside the bedroom");
  });

  it("gates recording on explicit consent, shows provisional Pause check, deletes audio after full pass, and supports After edit/tick/delete", async () => {
    resetTherapyPrepCache();
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putTherapySession({
      id: "th-1",
      status: "planned",
      at: "2026-11-30T10:00:00.000Z",
      scheduledAt: "2026-11-30T10:00:00.000Z",
      title: "Friday therapy",
      consentGiven: false,
      plannedTopics: [
        { id: "top-1", text: "Evening walk routine" },
        { id: "top-2", text: "Calling parents on Sunday" },
      ],
      transcriptSegments: [],
      notes: [],
      suggestedToTry: [],
      topicsNotReached: [],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const { captureDeps, triggerWorkletPcm } = createFakeCaptureDeps();
    let failFullStt = true;
    const api = apiFrom(async (url, init) => {
      if (url === "/api/stt/live") {
        return jsonResponse(200, { text: "I kept my evening walk routine this week." });
      }
      if (url === "/api/session/check") {
        const body = JSON.parse(String(init?.body)) as TaskRequestOf<"sessionCheck">;
        return jsonResponse(200, {
          topics: body.topics.map((t) =>
            t.id === "top-1"
              ? { id: t.id, raised: true, quote: "I kept my evening walk routine this week." }
              : { id: t.id, raised: false },
          ),
        });
      }
      if (url === "/api/stt/full") {
        if (failFullStt) return busyResponse();
        return jsonResponse(200, {
          segments: [
            { speaker: "patient", text: "I kept my evening walk routine this week." },
            { speaker: "doctor", text: "Try writing down one boundary before Sunday calls." },
          ],
        });
      }
      if (url === "/api/session/after") {
        return jsonResponse(200, {
          safety: { crisis: false },
          notes: [{ text: "Kept up the evening walk routine.", quote: "I kept my evening walk routine this week." }],
          topicsNotReached: [{ id: "top-2" }],
          therapistSaidToTry: [
            { text: "Write down one boundary before Sunday calls.", quote: "Try writing down one boundary before Sunday calls." },
          ],
          reflectionPrompt: "Notice what feels calmer after your evening walk.",
        });
      }
      if (url === "/api/safety/screen") return jsonResponse(200, { crisis: false });
      return busyResponse();
    });

    renderScreen(
      <TherapyScreen store={store} api={api} captureDeps={captureDeps} mp3Encode={asyncMp3Encode} />,
      { store, api, section: "mind", path: "/therapy" },
    );

    await user.click(await screen.findByRole("button", { name: /Consent & record/ }));
    const startBtn = screen.getByRole("button", { name: "Start recording" });
    expect(startBtn).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "I asked my therapist and they agreed to recording." }));
    await waitFor(() => expect(startBtn).toBeEnabled());
    expect(await screen.findByText(/Consent confirmed at/)).toBeInTheDocument();
    const afterConsent = await store.getTherapySession("th-1");
    expect(afterConsent?.consentGiven).toBe(true);
    expect(afterConsent?.consentAt).toBeTruthy();

    await user.click(startBtn);
    expect(await screen.findByRole("button", { name: "Pause" })).toBeInTheDocument();

    // Feed 7s speech + 1s silence so chunker cuts a live chunk and check provisional Pause check
    act(() => {
      triggerWorkletPcm(speechSamples(7));
      triggerWorkletPcm(new Float32Array(16_000));
    });
    await waitFor(
      () => {
        expect(screen.getByText("I kept my evening walk routine this week.")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    await user.click(screen.getByRole("button", { name: /Pause check/ }));
    const pausePanel = await screen.findByTestId("therapy-pause-check");
    expect(within(pausePanel).getByText(/Provisional — from live preview only/)).toBeInTheDocument();
    expect(within(pausePanel).getByText("Calling parents on Sunday")).toBeInTheDocument();

    // End session while full STT is busy -> keeps audio for retry and saves nothing from live preview
    await user.click(screen.getByRole("button", { name: "End session" }));
    expect(await screen.findByRole("button", { name: "Retry transcription" }, { timeout: 10_000 })).toBeInTheDocument();
    expect((await store.getTherapySession("th-1"))?.transcriptSegments).toHaveLength(0);
    expect((await store.listAudioIds()).length).toBeGreaterThan(0);

    // Retry transcription when full STT succeeds -> saves transcript, deletes audio, opens After
    failFullStt = false;
    await user.click(screen.getByRole("button", { name: "Retry transcription" }));
    expect(await screen.findByText("Kept up the evening walk routine.", undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByText("Calling parents on Sunday")).toBeInTheDocument();
    expect(screen.getByText("Notice what feels calmer after your evening walk.")).toBeInTheDocument();
    await waitFor(async () => expect(await store.listAudioIds()).toHaveLength(0));

    // Tick "suggested to try"
    const tryCheck = screen.getByRole("checkbox", { name: "Write down one boundary before Sunday calls." });
    await user.click(tryCheck);
    await waitFor(async () => {
      const updated = await store.getTherapySession("th-1");
      expect(updated?.suggestedToTry[0]?.tried).toBe(true);
    });

    // Edit reflection prompt
    await user.click(screen.getByRole("button", { name: "Edit reflection prompt" }));
    const refBox = screen.getByRole("textbox", { name: "Reflection prompt" });
    await user.clear(refBox);
    await user.type(refBox, "What helped you unwind after work?");
    await user.click(screen.getByRole("button", { name: "Save prompt" }));
    expect(await screen.findByText("What helped you unwind after work?")).toBeInTheDocument();

    // Delete session
    await user.click(screen.getByRole("button", { name: "Delete this session" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(await store.listTherapySessions()).toHaveLength(0));
  }, 20_000);

  it("shows warm message and helplines first on After when a crisis signal is present, and renders sample notice", async () => {
    resetTherapyPrepCache();
    const user = userEvent.setup({ delay: null });
    const store = await sampleStore();
    const { captureDeps, triggerWorkletPcm } = createFakeCaptureDeps();
    const api = apiFrom(async (url) => {
      if (url === "/api/stt/live") return jsonResponse(200, { text: "" });
      if (url === "/api/stt/full") {
        return jsonResponse(200, {
          segments: [{ speaker: "patient", text: "Mujhe ab jeene ka mann nahi karta." }],
        });
      }
      if (url === "/api/session/after") {
        return jsonResponse(200, {
          safety: { crisis: true },
          notes: [{ text: "Shared feeling overwhelmed.", quote: "Mujhe ab jeene ka mann nahi karta." }],
          topicsNotReached: [],
          therapistSaidToTry: [],
          reflectionPrompt: "What felt supportive?",
        });
      }
      return busyResponse();
    });

    renderScreen(
      <TherapyScreen store={store} api={api} captureDeps={captureDeps} mp3Encode={asyncMp3Encode} />,
      { store, api, section: "mind", path: "/therapy" },
    );

    expect(
      await screen.findByText("This is a made-up sample, so you can look around. It is not your record."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Consent & record/ }));
    await user.click(screen.getByRole("checkbox", { name: "I asked my therapist and they agreed to recording." }));
    await user.click(screen.getByRole("button", { name: "Start recording" }));
    act(() => {
      triggerWorkletPcm(speechSamples(1.2));
    });
    await user.click(screen.getByRole("button", { name: "End session" }));

    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    expect(screen.getByText(/Humne aage ke session notes abhi rok diye hain/)).toBeInTheDocument();
    // Reflection prompt is paused behind the warm crisis message
    expect(screen.queryByText("What felt supportive?")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Continue to session notes" }));
    expect(await screen.findByText("What felt supportive?")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Help is available" })).toBeInTheDocument();
  }, 20_000);

  it("treats an empty full pass as nobody spoke and deletes the audio", async () => {
    resetTherapyPrepCache();
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putTherapySession({
      id: "th-empty",
      status: "planned",
      at: "2026-11-30T10:00:00.000Z",
      title: "Quiet session",
      consentGiven: false,
      plannedTopics: [],
      transcriptSegments: [],
      notes: [],
      suggestedToTry: [],
      topicsNotReached: [],
      createdAt: NOW,
      updatedAt: NOW,
    });
    const { captureDeps, triggerWorkletPcm } = createFakeCaptureDeps();
    const api = apiFrom(async (url) => {
      if (url === "/api/stt/live") return jsonResponse(200, { text: "hallucinated live" });
      if (url === "/api/stt/full") return jsonResponse(200, { segments: [] });
      return busyResponse();
    });

    renderScreen(
      <TherapyScreen store={store} api={api} captureDeps={captureDeps} mp3Encode={asyncMp3Encode} />,
      { store, api, section: "mind", path: "/therapy" },
    );

    await user.click(await screen.findByRole("button", { name: /Consent & record/ }));
    await user.click(screen.getByRole("checkbox", { name: "I asked my therapist and they agreed to recording." }));
    await user.click(screen.getByRole("button", { name: "Start recording" }));
    act(() => {
      triggerWorkletPcm(speechSamples(1.2));
    });
    await user.click(screen.getByRole("button", { name: "End session" }));

    expect(await screen.findByText("Nothing was heard in the recording. Nothing was saved.")).toBeInTheDocument();
    const updated = await store.getTherapySession("th-empty");
    expect(updated?.transcriptSegments).toHaveLength(0);
    await waitFor(async () => expect(await store.listAudioIds()).toHaveLength(0));
  }, 20_000);

  it("blocks Start new recording beside retained audio, requires discard confirm, saves transcript before deleting audio, and keeps audio if save fails", async () => {
    resetTherapyPrepCache();
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putTherapySession({
      id: "th-audio-order",
      status: "planned",
      at: "2026-12-10T10:00:00.000Z",
      scheduledAt: "2026-12-10T10:00:00.000Z",
      title: "Audio order session",
      consentGiven: false,
      plannedTopics: [{ id: "top-1", text: "Sleep routine" }],
      transcriptSegments: [],
      notes: [],
      suggestedToTry: [],
      topicsNotReached: [],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const events: string[] = [];
    const origPut = store.putTherapySession.bind(store);
    const origDeleteAudio = store.deleteAudio.bind(store);
    let failSaveTranscript = true;
    store.putTherapySession = async (session) => {
      if (session.transcriptSegments.length > 0) {
        events.push("putTherapySession:transcript");
        if (failSaveTranscript) throw new Error("Simulated storage write error");
      }
      return origPut(session);
    };
    store.deleteAudio = async (id) => {
      events.push("deleteAudio");
      return origDeleteAudio(id);
    };

    const { captureDeps, triggerWorkletPcm } = createFakeCaptureDeps();
    let failFullStt = true;
    const api = apiFrom(async (url) => {
      if (url === "/api/stt/live") return jsonResponse(200, { text: "Live words" });
      if (url === "/api/stt/full") {
        if (failFullStt) return busyResponse();
        return jsonResponse(200, {
          segments: [{ speaker: "patient", text: "Final sleep words." }],
        });
      }
      if (url === "/api/session/after") {
        return jsonResponse(200, {
          safety: { crisis: false },
          notes: [{ text: "Final sleep words.", quote: "Final sleep words." }],
          topicsNotReached: [],
          therapistSaidToTry: [],
          reflectionPrompt: "How did rest feel?",
        });
      }
      if (url === "/api/safety/screen") return jsonResponse(200, { crisis: false });
      return busyResponse();
    });

    renderScreen(
      <TherapyScreen store={store} api={api} captureDeps={captureDeps} mp3Encode={asyncMp3Encode} />,
      { store, api, section: "mind", path: "/therapy" },
    );

    await user.click(await screen.findByRole("button", { name: /Consent & record/ }));
    await user.click(screen.getByRole("checkbox", { name: "I asked my therapist and they agreed to recording." }));
    await user.click(screen.getByRole("button", { name: "Start recording" }));
    act(() => {
      triggerWorkletPcm(speechSamples(1.2));
    });
    await user.click(screen.getByRole("button", { name: "End session" }));

    // Item 2: Retained audio after failed full pass must NOT show "Start new recording" or "Start recording"
    expect(await screen.findByRole("button", { name: "Retry transcription" }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start new recording" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeInTheDocument();

    // Discard requires explicit confirmation; cancelling preserves audio
    await user.click(screen.getByRole("button", { name: "Discard saved audio" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Retry transcription" })).toBeInTheDocument();
    expect((await store.listAudioIds()).length).toBeGreaterThan(0);

    // Item 3: If saving transcript fails, audio is kept and NOT deleted
    failFullStt = false;
    await user.click(screen.getByRole("button", { name: "Retry transcription" }));
    expect(
      await screen.findByText(/Could not save the transcript\. Your recording is still kept safely/, undefined, {
        timeout: 10_000,
      }),
    ).toBeInTheDocument();
    expect((await store.listAudioIds()).length).toBeGreaterThan(0);
    expect(events).toEqual(["putTherapySession:transcript"]);

    // Once save succeeds, transcript is saved BEFORE audio is deleted
    failSaveTranscript = false;
    await user.click(screen.getByRole("button", { name: "Retry transcription" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Session notes" })).toBeInTheDocument(), {
      timeout: 10_000,
    });
    expect(screen.getByText("How did rest feel?")).toBeInTheDocument();
    await waitFor(async () => expect(await store.listAudioIds()).toHaveLength(0));
    expect(events.indexOf("putTherapySession:transcript")).toBeLessThan(events.indexOf("deleteAudio"));
    // Item 8: identical quote is NOT duplicated as a blockquote (only 1 in note <p> + 1 in transcript <li>)
    expect(screen.getAllByText("Final sleep words.")).toHaveLength(2);
    expect(document.querySelectorAll("blockquote")).toHaveLength(0);
    // Item 7: After tab and header show recorded date, not planned date (10 Dec 2026)
    const recordedSession = await store.getTherapySession("th-audio-order");
    const recordedLabel = dayLabel(recordedSession!.at);
    const plannedLabel = dayLabel("2026-12-10T10:00:00.000Z");
    expect(recordedLabel).not.toBe(plannedLabel);
    expect(screen.getByRole("tab", { name: `After (${recordedLabel})` })).toBeInTheDocument();
    expect(screen.queryByText(plannedLabel)).not.toBeInTheDocument();
  }, 20_000);

  it("keeps a raised topic raised on later pause checks and hides identical quotes while showing differing quotes", async () => {
    resetTherapyPrepCache();
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putTherapySession({
      id: "th-monotonic",
      status: "planned",
      at: "2026-11-29T10:00:00.000Z",
      title: "Monotonic check",
      consentGiven: false,
      plannedTopics: [
        { id: "top-a", text: "Evening walk" },
        { id: "top-b", text: "Sunday call" },
      ],
      transcriptSegments: [],
      notes: [],
      suggestedToTry: [],
      topicsNotReached: [],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const { captureDeps, triggerWorkletPcm } = createFakeCaptureDeps();
    let checkCalls = 0;
    let liveCalls = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/stt/live") {
        liveCalls += 1;
        return jsonResponse(200, { text: `Chunk ${liveCalls} words about evening walk.` });
      }
      if (url === "/api/session/check") {
        checkCalls += 1;
        if (checkCalls === 1) {
          return jsonResponse(200, {
            topics: [
              { id: "top-a", raised: true, quote: "Chunk 1 words about evening walk." },
              { id: "top-b", raised: false },
            ],
          });
        }
        // Later check drops top-a back to raised: false -> UI must keep top-a raised!
        return jsonResponse(200, {
          topics: [
            { id: "top-a", raised: false },
            { id: "top-b", raised: false },
          ],
        });
      }
      if (url === "/api/stt/full") {
        return jsonResponse(200, {
          segments: [{ speaker: "patient", text: "I went for a walk and felt calmer." }],
        });
      }
      if (url === "/api/session/after") {
        return jsonResponse(200, {
          safety: { crisis: false },
          notes: [
            { text: "I went for a walk and felt calmer.", quote: "I went for a walk and felt calmer." },
            { text: "Walk helped clear my head.", quote: "I went for a walk and felt calmer." },
          ],
          topicsNotReached: [{ id: "top-b" }],
          therapistSaidToTry: [],
          reflectionPrompt: "What helped?",
        });
      }
      if (url === "/api/safety/screen") return jsonResponse(200, { crisis: false });
      return busyResponse();
    });

    renderScreen(
      <TherapyScreen store={store} api={api} captureDeps={captureDeps} mp3Encode={asyncMp3Encode} />,
      { store, api, section: "mind", path: "/therapy" },
    );

    await user.click(await screen.findByRole("button", { name: /Consent & record/ }));
    await user.click(screen.getByRole("checkbox", { name: "I asked my therapist and they agreed to recording." }));
    await user.click(screen.getByRole("button", { name: "Start recording" }));

    act(() => {
      triggerWorkletPcm(speechSamples(7));
      triggerWorkletPcm(new Float32Array(16_000));
    });
    await waitFor(() => expect(checkCalls).toBeGreaterThanOrEqual(1), { timeout: 5000 });
    await user.click(screen.getByRole("button", { name: /Pause check/ }));
    let panel = await screen.findByTestId("therapy-pause-check");
    expect(within(panel).getByText("Raised so far")).toBeInTheDocument();
    expect(within(panel).getByText("Chunk 1 words about evening walk.")).toBeInTheDocument();

    // Second live chunk triggers second sessionCheck returning raised: false for top-a
    await new Promise((r) => setTimeout(r, 6200));
    act(() => {
      triggerWorkletPcm(speechSamples(7));
      triggerWorkletPcm(new Float32Array(16_000));
    });
    await waitFor(() => expect(checkCalls).toBeGreaterThanOrEqual(2), { timeout: 5000 });
    panel = screen.getByTestId("therapy-pause-check");
    expect(within(panel).getByText("Raised so far")).toBeInTheDocument();
    expect(within(panel).getByText("Chunk 1 words about evening walk.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "End session" }));
    expect(await screen.findByText("Walk helped clear my head.", undefined, { timeout: 10_000 })).toBeInTheDocument();
    // Quote appears once in blockquote (under "Walk helped clear my head."), once in identical note <p>, once in transcript <li>
    expect(screen.getAllByText("I went for a walk and felt calmer.")).toHaveLength(3);
    expect(document.querySelectorAll("blockquote")).toHaveLength(1);
  }, 30_000);

  it("persists After crisis pause across retry, leave, and reload, allows plain-note save after Stop for now, and clears on delete", async () => {
    resetTherapyPrepCache();
    const { IDBFactory } = await import("fake-indexeddb");
    const previousIdb = globalThis.indexedDB;
    globalThis.indexedDB = new IDBFactory();
    try {
      const user = userEvent.setup({ delay: null });
      const store = await freshStore();
      await store.putTherapySession({
        id: "th-crisis-after",
        status: "completed",
        at: "2026-11-29T10:00:00.000Z",
        title: "Hard session",
        consentGiven: true,
        consentAt: NOW,
        plannedTopics: [],
        transcriptSegments: [{ speaker: "patient", text: "I felt hopeless all week." }],
        notes: [],
        suggestedToTry: [],
        topicsNotReached: [],
        createdAt: NOW,
        updatedAt: NOW,
      });

      let mode: "busy" | "crisis" = "busy";
      const api = apiFrom(async (url) => {
        if (url === "/api/session/after") {
          if (mode === "busy") return busyResponse();
          return jsonResponse(200, {
            safety: { crisis: true },
            notes: [{ text: "Felt hopeless.", quote: "I felt hopeless all week." }],
            topicsNotReached: [],
            therapistSaidToTry: [],
            reflectionPrompt: "Secret reflection that must stay paused",
          });
        }
        if (url === "/api/safety/screen") {
          return jsonResponse(200, { crisis: mode === "crisis" });
        }
        return busyResponse();
      });

      const first = renderScreen(<TherapyScreen store={store} api={api} />, {
        store,
        api,
        section: "mind",
        path: "/therapy",
      });

      // Retry when sessionAfter returns safety.crisis: true -> MUST pause and NOT show notes/reflection!
      mode = "crisis";
      await user.click(await screen.findByRole("button", { name: "Retry session notes" }));
      expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
      expect(
        await screen.findByText(/We have paused the session notes for now/, undefined, { timeout: 10_000 }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Secret reflection that must stay paused")).not.toBeInTheDocument();

      // Leave and reload -> pause MUST persist from IndexedDB!
      first.unmount();
      renderScreen(<TherapyScreen store={store} api={api} />, {
        store,
        api,
        section: "mind",
        path: "/therapy",
      });
      expect(await screen.findByText(/We have paused the session notes for now/)).toBeInTheDocument();
      expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
      expect(screen.queryByText("Secret reflection that must stay paused")).not.toBeInTheDocument();

      // Choose Stop for now -> saving transcript as a plain note must STILL be possible
      await user.click(screen.getByRole("button", { name: "Stop for now" }));
      await waitFor(() =>
        expect(screen.queryByText(/We have paused the session notes for now/)).not.toBeInTheDocument(),
      );
      expect(screen.queryByText("Secret reflection that must stay paused")).not.toBeInTheDocument();
      const savePlainBtn = await screen.findByRole("button", { name: "Save transcript as a plain note" });
      await user.click(savePlainBtn);
      await waitFor(async () => expect(await store.listMindCheckIns()).toHaveLength(1));

      // Delete session removes persisted After state too
      await user.click(screen.getByRole("button", { name: "Delete this session" }));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
      await waitFor(async () => expect(await store.listTherapySessions()).toHaveLength(0));

      // Leaving while sessionAfter was in-flight (pendingAfterCall: true) -> reload runs safety check and pauses
      const { saveTherapyAfterState } = await import("./therapy-logic");
      await store.putTherapySession({
        id: "th-inflight",
        status: "completed",
        at: "2026-11-29T10:00:00.000Z",
        title: "In-flight session",
        consentGiven: true,
        consentAt: NOW,
        plannedTopics: [],
        transcriptSegments: [{ speaker: "patient", text: "Subtle server-only crisis signal." }],
        notes: [],
        suggestedToTry: [],
        topicsNotReached: [],
        createdAt: NOW,
        updatedAt: NOW,
      });
      await saveTherapyAfterState("th-inflight", {
        crisisPaused: false,
        crisisAcknowledged: false,
        stoppedWithoutNotes: false,
        plainNoteSaved: false,
        stashedAfter: null,
        pendingAfterCall: true,
      });
      renderScreen(<TherapyScreen store={store} api={api} />, {
        store,
        api,
        section: "mind",
        path: "/therapy",
      });
      expect(await screen.findByText(/We have paused the session notes for now/)).toBeInTheDocument();
      expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
      expect(screen.queryByText("Secret reflection that must stay paused")).not.toBeInTheDocument();
    } finally {
      if (previousIdb) globalThis.indexedDB = previousIdb;
      else Reflect.deleteProperty(globalThis, "indexedDB");
    }
  });
});
