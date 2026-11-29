import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { createMedicineRecord, createMemoryStore, type AudioRecord } from "@mentioned/core/store";
import { createApiClient, type FetchLike } from "../../../api/client";
import {
  encodePcmToMp3,
  RecordingBuffer,
  type CaptureDependencies,
  type CaptureWorkletNodeLike,
} from "../../../audio";
import { UploadScreen } from "../../upload/UploadScreen";
import { VisitScreen } from "../VisitScreen";
import { AfterVisitSection } from "../components/AfterVisitSection";
import { CatchReportView } from "../components/CatchReportView";
import { TranscriptView } from "../components/TranscriptView";
import { RESEARCH_INTRO, reconcileCatchReport, runVisitClashCheck } from "../logic";

const NOW = "2026-11-29T12:00:00.000Z";

function createFakeCaptureDeps(options?: { failMic?: boolean }): {
  captureDeps: CaptureDependencies;
  triggerWorkletPcm: (samples: Float32Array) => void;
} {
  let activePort: CaptureWorkletNodeLike["port"] | null = null;

  const captureDeps: CaptureDependencies = {
    isSecureContext: () => true,
    getUserMedia: async () => {
      if (options?.failMic) {
        throw new DOMException("Permission denied", "NotAllowedError");
      }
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
          sampleRate: 48_000,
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

  const triggerWorkletPcm = (samples: Float32Array) => {
    const copy = new Float32Array(samples);
    activePort?.onmessage?.({
      data: { type: "pcm", buffer: copy.buffer },
    } as MessageEvent);
  };

  return { captureDeps, triggerWorkletPcm };
}

describe("VisitScreen & UploadScreen", () => {
  it("loads saved upcoming brief without calling visitPrepare, and preserves user edits on refresh", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();

    let prepareCalls = 0;
    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/visit/prepare") {
          prepareCalls += 1;
          const reqBody = {
            items: [
              { id: "bi-ai-fresh", kind: "since_last_visit", text: "Freshly updated blood panel note." },
            ],
          };
          // Return valid id from request by reading last fetch? Let's pass through in real test below.
          return new Response(JSON.stringify(reqBody), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    // Override with request-aware fetch so idsHold passes
    const requestAwareApi = createApiClient({
      fetch: async (url, init) => {
        if (url === "/api/visit/prepare") {
          prepareCalls += 1;
          const parsed = JSON.parse(String(init.body)) as { itemIds: string[] };
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: parsed.itemIds[0]!,
                  kind: "since_last_visit",
                  text: "Updated lab note from history.",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return api.call("status", undefined) as unknown as Response;
      },
    });

    render(
      <MemoryRouter initialEntries={["/visit"]}>
        <VisitScreen store={store} api={requestAwareApi} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Brief tingling in left fingers/i)).toBeInTheDocument();
    });
    // Saved brief shown without calling AI
    expect(prepareCalls).toBe(0);

    // Add a user question
    await user.type(
      screen.getByLabelText("Item or question text"),
      "Ask if Vitamin D supplement is needed?",
    );
    await user.click(screen.getByRole("button", { name: "Save to brief" }));

    await waitFor(() => {
      expect(screen.getByText("Ask if Vitamin D supplement is needed?")).toBeInTheDocument();
    });

    // Refresh brief -> calls visitPrepare once, keeps user question AND adds fresh AI item
    await user.click(screen.getByRole("button", { name: "Refresh brief" }));

    await waitFor(() => {
      expect(prepareCalls).toBe(1);
      expect(screen.getByText("Updated lab note from history.")).toBeInTheDocument();
      expect(screen.getByText("Ask if Vitamin D supplement is needed?")).toBeInTheDocument();
    });
  }, 15_000);

  it("enforces consent gate and completes visit with local clashes and plain no-speech message when mic fails", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();
    const { captureDeps } = createFakeCaptureDeps({ failMic: true });

    const fetchMock: FetchLike = async (url) => {
      throw new Error(`Unexpected ${url}`);
    };

    render(
      <MemoryRouter initialEntries={["/visit"]}>
        <VisitScreen
          store={store}
          api={createApiClient({ fetch: fetchMock })}
          captureDeps={captureDeps}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Consent & record/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Consent & record/i }));

    const startBtn = screen.getByRole("button", { name: "Start recording" });
    expect(startBtn).toBeDisabled();

    // Confirm consent
    await user.click(screen.getByLabelText(/I asked my doctor and they agreed to recording/i));
    expect(startBtn).toBeEnabled();

    // Mic fails with NotAllowedError -> Listening badge must NOT appear, End visit still works!
    await user.click(startBtn);
    await waitFor(() => {
      expect(screen.queryByTestId("listening-badge")).not.toBeInTheDocument();
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "End visit" }));

    await waitFor(() => {
      expect(screen.getByTestId("catch-report")).toBeInTheDocument();
      // Local DDInter clash (Telma 40 + Combiflam) is still shown and no false unmentioned claims are made
      expect(screen.getByTestId("clash-list")).toHaveTextContent(/Telmisartan/i);
      expect(screen.getByTestId("clash-list")).toHaveTextContent(/Ibuprofen/i);
      expect(screen.getByTestId("no-speech-notice")).toHaveTextContent(/no speech was heard/i);
      expect(screen.queryByTestId("never-mentioned-list")).not.toBeInTheDocument();
      expect(screen.queryByTestId("questions-unasked-list")).not.toBeInTheDocument();
      expect(screen.getByText(/doctor's judgement always comes first/i)).toBeVisible();
    });
  }, 15_000);

  it("shows typed AI is busy state and local clashes when Catch/After AI fails on a recorded visit", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;

    const buf = new RecordingBuffer({
      ownerKind: "visit",
      ownerId: upcoming.id,
      mode: "visit",
      language: "hinglish",
      store,
    });
    buf.append(new Int16Array(16_000));
    buf.setLiveChunks([
      {
        index: 0,
        startMs: 0,
        endMs: 1000,
        status: "done",
        text: "Morning chakkar since Monday.",
        attempts: 1,
      },
    ]);
    await buf.flush();
    await store.putVisit({
      ...upcoming,
      status: "in_progress",
      consentGiven: true,
      consentAt: NOW,
      audioId: buf.recordingId,
    });

    const api = createApiClient({
      fetch: async (url) => {
        if (
          url === "/api/stt/full" ||
          url === "/api/visit/after" ||
          url === "/api/visit/catch" ||
          url === "/api/safety/screen"
        ) {
          return new Response(
            JSON.stringify({
              error: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
            }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    render(
      <MemoryRouter initialEntries={["/visit"]}>
        <VisitScreen
          store={store}
          api={api}
          mp3Encode={async (samples, sr, kbps) => encodePcmToMp3(samples, sr, kbps)}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Finish saved recording" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Finish saved recording" }));

    await waitFor(
      () => {
        expect(screen.getByTestId("catch-report")).toBeInTheDocument();
        expect(screen.getByTestId("catch-report")).toHaveTextContent(/AI is busy/i);
        expect(screen.getByTestId("clash-list")).toHaveTextContent(/Telmisartan/i);
        expect(screen.getAllByRole("button", { name: "Retry missing parts" }).length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 10_000 },
    );
  }, 15_000);

  it("recovers an interrupted recording on mount and surfaces Crisis card when safety flags crisis", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();

    const visits = await store.listVisits({ status: "planned" });
    const upcoming = visits[0]!;

    // Simulate an interrupted recording persisted in IndexedDB before reload
    const buf = new RecordingBuffer({
      ownerKind: "visit",
      ownerId: upcoming.id,
      mode: "visit",
      language: "hinglish",
      store,
    });
    buf.append(new Int16Array(16_000)); // 1 second of PCM
    buf.setLiveChunks([
      {
        index: 0,
        startMs: 0,
        endMs: 1000,
        status: "done",
        text: "I feel hopeless and want to hurt myself.",
        attempts: 1,
      },
    ]);
    await buf.flush();

    await store.putVisit({
      ...upcoming,
      status: "in_progress",
      consentGiven: true,
      consentAt: NOW,
      audioId: buf.recordingId,
    });

    const audioIds = await store.listAudioIds();
    expect(audioIds.length).toBeGreaterThan(0);

    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/stt/full") {
          return new Response(
            JSON.stringify({
              segments: [
                {
                  speaker: "patient",
                  text: "I feel hopeless and want to hurt myself.",
                  startMs: 0,
                  endMs: 1000,
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/visit/after") {
          return new Response(
            JSON.stringify({ heardPrescriptions: [], heardInstructions: [] }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/safety/screen") {
          return new Response(JSON.stringify({ crisis: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/visit/catch") {
          return new Response(
            JSON.stringify({
              neverMentioned: [],
              medicinesNeverMentioned: [],
              clashes: [],
              questionsUnasked: [],
              betterAnswers: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    // Dummy mp3Encode via controller option isn't passed directly to VisitScreen,
    // so check recovered state + Finish saved recording button OR test with stub AudioContext.
    // Verify recovery automatically lands on Live stage with recovered transcript!
    render(
      <MemoryRouter initialEntries={["/visit"]}>
        <VisitScreen
          store={store}
          api={api}
          mp3Encode={async (samples, sr, kbps) => encodePcmToMp3(samples, sr, kbps)}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("live-transcript-box")).toHaveTextContent(
        "I feel hopeless and want to hurt myself.",
      );
      expect(screen.getByRole("button", { name: "Finish saved recording" })).toBeInTheDocument();
    });

    // Finish the recovered recording -> falls back to live text, runs safetyScreen -> renders Crisis card!
    await user.click(screen.getByRole("button", { name: "Finish saved recording" }));
    await waitFor(() => {
      expect(screen.getByTestId("catch-report")).toBeInTheDocument();
      expect(screen.getByText(/14416/)).toBeInTheDocument();
      expect(screen.getByText(/112/)).toBeInTheDocument();
    });
  }, 15_000);

  it("UploadScreen enforces consent gate and shows typed empty-file error", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();
    const api = createApiClient({
      fetch: async () => new Response("{}", { status: 200 }),
    });

    render(
      <MemoryRouter initialEntries={["/upload"]}>
        <UploadScreen store={store} api={api} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Audio file")).toBeInTheDocument();
    });

    const uploadBtn = screen.getByRole("button", { name: "Transcribe and check visit" });
    expect(uploadBtn).toBeDisabled();

    const emptyFile = new File([], "empty.wav", { type: "audio/wav" });
    await user.upload(screen.getByLabelText("Audio file"), emptyFile);
    await user.click(screen.getByLabelText(/I asked my doctor and they agreed to recording/i));
    expect(uploadBtn).toBeEnabled();
    await user.click(uploadBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/empty/i);
    });

    const checkType: AudioRecord["ownerKind"] = "visit";
    expect(checkType).toBe("visit");
  }, 15_000);

  it("UploadScreen handles an empty full pass without speech by showing saved-medicine clashes and no false claims", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();

    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/stt/full") {
          return new Response(JSON.stringify({ segments: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const fakeDecodeCtx = {
      sampleRate: 16_000,
      state: "running",
      decodeAudioData: async () =>
        ({
          length: 16_000,
          duration: 1,
          sampleRate: 16_000,
          numberOfChannels: 1,
          getChannelData: () => new Float32Array(16_000),
        }) as unknown as AudioBuffer,
      close: async () => undefined,
    } as unknown as AudioContext;

    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;

    render(
      <MemoryRouter initialEntries={["/upload"]}>
        <UploadScreen
          store={store}
          api={api}
          captureDeps={{ createAudioContext: () => fakeDecodeCtx }}
          mp3Encode={async (samples, sr, kbps) => encodePcmToMp3(samples, sr, kbps)}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Audio file")).toBeInTheDocument();
    });

    const wavFile = new File([new Uint8Array(64)], "silent.wav", { type: "audio/wav" });
    await user.upload(screen.getByLabelText("Audio file"), wavFile);
    await user.click(screen.getByLabelText(/I asked my doctor and they agreed to recording/i));
    await user.selectOptions(screen.getByLabelText("Visit"), upcoming.id);
    await user.click(screen.getByRole("button", { name: "Transcribe and check visit" }));

    await waitFor(() => {
      expect(screen.getByTestId("catch-report")).toBeInTheDocument();
      expect(screen.getByTestId("no-speech-notice")).toHaveTextContent(/no speech was heard/i);
      expect(screen.getByTestId("clash-list")).toHaveTextContent(/Telmisartan/i);
      expect(screen.queryByTestId("never-mentioned-list")).not.toBeInTheDocument();
      expect(screen.queryByTestId("questions-unasked-list")).not.toBeInTheDocument();
    });
  }, 15_000);

  it("displays real processing step without fake percentages and shows local clashes early while report AI runs", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;

    const buf = new RecordingBuffer({
      ownerKind: "visit",
      ownerId: upcoming.id,
      mode: "visit",
      language: "hinglish",
      store,
    });
    buf.append(new Int16Array(16_000));
    buf.setLiveChunks([
      {
        index: 0,
        startMs: 0,
        endMs: 1000,
        status: "done",
        text: "Morning dizziness twice this week.",
        attempts: 1,
      },
    ]);
    await buf.flush();
    await store.putVisit({
      ...upcoming,
      status: "in_progress",
      consentGiven: true,
      consentAt: NOW,
      audioId: buf.recordingId,
    });

    let resolveCatch: ((res: Response) => void) | null = null;
    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/stt/full") {
          return new Response(
            JSON.stringify({
              segments: [{ speaker: "patient", text: "Morning dizziness twice this week." }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/visit/after") {
          return new Response(JSON.stringify({ heardPrescriptions: [], heardInstructions: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/safety/screen") {
          return new Response(JSON.stringify({ crisis: false }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/visit/catch") {
          return new Promise<Response>((resolve) => {
            resolveCatch = resolve;
          });
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    render(
      <MemoryRouter initialEntries={["/visit"]}>
        <VisitScreen
          store={store}
          api={api}
          mp3Encode={async (samples, sr, kbps) => encodePcmToMp3(samples, sr, kbps)}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Finish saved recording" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Finish saved recording" }));

    await waitFor(() => {
      const stepEl = screen.getByTestId("visit-processing-step");
      expect(stepEl).toHaveTextContent(/Writing your Before you leave report/i);
      expect(stepEl.textContent).not.toMatch(/%/);
      expect(screen.getByTestId("early-clashes-preview")).toHaveTextContent(/Telmisartan/i);
    });

    resolveCatch!(
      new Response(
        JSON.stringify({
          neverMentioned: [],
          medicinesNeverMentioned: [],
          clashes: [],
          questionsUnasked: [],
          betterAnswers: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("catch-report")).toBeInTheDocument();
    });
  }, 15_000);

  it("renders single-clash card without duplicate severity badges, keeps full-pass unmentioned items untampered by live ticks, and marks already-listed prescriptions", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const [history, activeMedicines, settings] = await Promise.all([
      store.getHistoryDigest("body"),
      store.listMedicines({ activeOnly: true }),
      store.getSettings(),
    ]);
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;
    const brief = (await store.listVisitBriefs(upcoming.id))[0]!;
    const firstItem = brief.items[0]!;

    const clashSummary = runVisitClashCheck({
      settings,
      activeMedicines,
      transcriptSegments: [{ speaker: "patient", text: "Morning dizziness." }],
    });

    const reconciled = reconcileCatchReport({
      brief: {
        ...brief,
        mentionedItems: [{ id: firstItem.id, quote: "morning dizziness" }],
      },
      history,
      transcriptSegments: [{ speaker: "patient", text: "Morning dizziness." }],
      clashSummary,
      aiCatch: {
        neverMentioned: [{ id: firstItem.id }],
        medicinesNeverMentioned: [],
        clashes: [],
        questionsUnasked: [],
        betterAnswers: [],
      },
      hasUntranscribedParts: false,
      crisisDetected: false,
    });

    render(
      <CatchReportView
        reconciled={reconciled}
        afterData={{
          heardPrescriptions: [
            { name: "Thyronorm", quote: "continue Thyronorm" },
            { name: "Voveran SR", doseAsSaid: "100", quote: "take Voveran SR 100" },
          ],
          heardInstructions: [],
        }}
        activeMedicines={activeMedicines}
        onConfirmAfter={async () => undefined}
      />,
    );

    const clashList = screen.getByTestId("clash-list");
    const firstCard = clashList.querySelector(".visit-item-surface") as HTMLElement;
    expect(firstCard).toBeTruthy();
    expect(within(firstCard).getAllByText("Moderate")).toHaveLength(1);

    const neverList = screen.getByTestId("never-mentioned-list");
    expect(neverList).toHaveTextContent(firstItem.text);
    expect(neverList).not.toHaveTextContent(/Partly covered/i);

    const rxList = screen.getByTestId("heard-prescriptions-list");
    expect(rxList).toHaveTextContent(/Already in your list/i);
    expect(screen.getByRole("button", { name: "Save to memory" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Look this up" })).not.toBeInTheDocument();
  });

  it("retries failed full-pass parts after reload and rebuilds Catch report from the full pass", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;

    const buf = new RecordingBuffer({
      ownerKind: "visit",
      ownerId: upcoming.id,
      mode: "visit",
      language: "hinglish",
      store,
    });
    buf.append(new Int16Array(16_000));
    buf.setLiveChunks([
      {
        index: 0,
        startMs: 0,
        endMs: 1000,
        status: "done",
        text: "Draft live text only.",
        attempts: 1,
      },
    ]);
    buf.setFullPassSegments([
      {
        span: { segmentIndex: 0, startMs: 0, endMs: 1000, startSample: 0, endSample: 16_000 },
        status: "failed",
        error: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
      },
    ]);
    await buf.flush();

    await store.putVisit({
      ...upcoming,
      status: "completed",
      consentGiven: true,
      consentAt: NOW,
      audioId: buf.recordingId,
      transcriptSegments: [],
      hasUntranscribedParts: true,
      uncertainRanges: [
        {
          segmentIndex: 0,
          startMs: 0,
          endMs: 1000,
          usedLiveFallback: false,
          reasonCode: "ai_busy",
          reasonMessage: "AI is busy. Try again in a moment.",
        },
      ],
    });

    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/stt/full") {
          return new Response(
            JSON.stringify({
              segments: [{ speaker: "doctor", text: "Take Voveran SR 100 once a day." }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/visit/after") {
          return new Response(
            JSON.stringify({
              heardPrescriptions: [
                { name: "Voveran SR", doseAsSaid: "100", timingAsSaid: "once a day", quote: "Take Voveran SR 100 once a day." },
              ],
              heardInstructions: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/safety/screen") {
          return new Response(JSON.stringify({ crisis: false }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/visit/catch") {
          return new Response(
            JSON.stringify({
              neverMentioned: [],
              medicinesNeverMentioned: [],
              clashes: [],
              questionsUnasked: [],
              betterAnswers: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    render(
      <MemoryRouter initialEntries={[`/visit?id=${upcoming.id}`]}>
        <VisitScreen
          store={store}
          api={api}
          mp3Encode={async (samples, sr, kbps) => encodePcmToMp3(samples, sr, kbps)}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const topBanner = screen.getByTestId("untranscribed-top-banner");
      expect(within(topBanner).getByRole("button", { name: "Retry missing parts" })).toBeInTheDocument();
      expect(screen.queryByText("Draft live text only.")).not.toBeInTheDocument();
    });

    await user.click(
      within(screen.getByTestId("untranscribed-top-banner")).getByRole("button", {
        name: "Retry missing parts",
      }),
    );

    await waitFor(
      () => {
        expect(screen.getByLabelText("Transcript segments")).toHaveTextContent(
          "Take Voveran SR 100 once a day.",
        );
        expect(screen.getByTestId("heard-prescriptions-list")).toHaveTextContent("Voveran SR");
        expect(screen.queryByRole("button", { name: "Retry missing parts" })).not.toBeInTheDocument();
      },
      { timeout: 10_000 },
    );
  }, 15_000);

  it("keeps existing brief when refresh fails and shows honest retry", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const user = userEvent.setup();
    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/visit/prepare") {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "AI is busy. Try again in a moment." } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    render(
      <MemoryRouter initialEntries={["/visit"]}>
        <VisitScreen store={store} api={api} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Brief tingling in left fingers/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Refresh brief" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("AI is busy. Try again in a moment.");
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
      expect(screen.getByText(/Brief tingling in left fingers/i)).toBeInTheDocument();
    });
  }, 15_000);

  it("shows a medicine this visit just saved as saved, and leaves an older row already in the list", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const active = await store.listMedicines({ activeOnly: true });
    const glycomet = createMedicineRecord({
      id: "med-glycomet",
      phraseAsSaid: "Glycomet 500",
      doseAsSaid: "500",
      timingAsSaid: "with breakfast",
      now: NOW,
    });
    const thyroQuote = "continue Thyronorm";
    const glycoQuote = "Take Glycomet 500 with breakfast.";
    render(
      <AfterVisitSection
        afterData={{
          heardPrescriptions: [
            { name: "Thyronorm", quote: thyroQuote },
            { name: "Glycomet", doseAsSaid: "500", timingAsSaid: "with breakfast", quote: glycoQuote },
          ],
          heardInstructions: [],
        }}
        confirmed={{
          medicines: [
            { name: "Thyronorm", quote: thyroQuote, medicineId: "sample-med-thyro", created: false },
            {
              name: "Glycomet",
              doseAsSaid: "500",
              timingAsSaid: "with breakfast",
              quote: glycoQuote,
              medicineId: glycomet.id,
              created: true,
            },
          ],
          instructions: [],
        }}
        activeMedicines={[...active, glycomet]}
        researchMode={false}
        researchResults={[]}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    const thyro = rows.find((row) => row.textContent?.includes("Thyronorm"));
    const glyco = rows.find((row) => row.textContent?.includes("Glycomet"));
    expect(thyro).toHaveTextContent("Already in your list");
    expect(thyro).not.toHaveTextContent("Saved from this visit");
    expect(glyco).toHaveTextContent("Saved from this visit");
    expect(glyco).not.toHaveTextContent("Already in your list");
  });

  it("shows the typed AI is busy state and a retry, with nothing invented", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <AfterVisitSection
        afterData={null}
        afterError={{ code: "ai_busy", message: "AI is busy. Try again in a moment." }}
        activeMedicines={[]}
        researchMode={false}
        researchResults={[]}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("after-visit")).toHaveTextContent("AI is busy. Try again in a moment.");
    expect(screen.queryByText(/Glycomet/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("hides research until the switch is on, then shows a saved result without a new ask", () => {
    const afterData = {
      heardPrescriptions: [],
      heardInstructions: [{ text: "Walk ten minutes after lunch.", quote: "Walk ten minutes after lunch." }],
    };
    const { rerender } = render(
      <AfterVisitSection
        afterData={afterData}
        activeMedicines={[]}
        researchMode={false}
        researchResults={[]}
        onResearch={async () => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: "Look this up" })).not.toBeInTheDocument();
    rerender(
      <AfterVisitSection
        afterData={afterData}
        activeMedicines={[]}
        researchMode
        researchResults={[]}
        onResearch={async () => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Look this up" })).toBeInTheDocument();
    rerender(
      <AfterVisitSection
        afterData={afterData}
        activeMedicines={[]}
        researchMode
        researchResults={[
          {
            claim: "Walk ten minutes after lunch.",
            result: { found: false },
          },
        ]}
        onResearch={async () => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: "Look this up" })).not.toBeInTheDocument();
    expect(screen.getByTestId("research-nothing")).toHaveTextContent("Nothing found");
    rerender(
      <AfterVisitSection
        afterData={afterData}
        activeMedicines={[]}
        researchMode
        researchResults={[
          {
            claim: "Walk ten minutes after lunch.",
            result: {
              found: true,
              summary: "One example abstract mentions this claim.",
              sources: [
                {
                  pmid: "12345678",
                  title: "Example title",
                  year: 2020,
                  link: "https://pubmed.ncbi.nlm.nih.gov/12345678/",
                },
              ],
            },
          },
        ]}
      />,
    );
    expect(screen.getByText(RESEARCH_INTRO)).toBeInTheDocument();
    expect(screen.getByText("Discuss this with your doctor. This is not a diagnosis.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PMID 12345678" })).toHaveAttribute(
      "href",
      "https://pubmed.ncbi.nlm.nih.gov/12345678/",
    );
  });

  it("explains briefPrepareError accurately without claiming missed-items check failed when visitCatch succeeded, and labels emptyFullPass ranges in TranscriptView", () => {
    const clashSummary = runVisitClashCheck({
      settings: { clashCheckEnabled: true },
      activeMedicines: [],
      transcriptSegments: [{ speaker: "doctor", text: "Continue Telma 40." }],
    });

    const briefErrorOnly = reconcileCatchReport({
      brief: null,
      history: { entries: [], medicines: [], allergies: [], pastVisits: [], checkIns: [] },
      transcriptSegments: [{ speaker: "doctor", text: "Continue Telma 40." }],
      clashSummary,
      aiCatch: {
        neverMentioned: [],
        medicinesNeverMentioned: [],
        clashes: [],
        questionsUnasked: [],
        betterAnswers: [],
      },
      briefPrepareError: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
      hasUntranscribedParts: false,
      crisisDetected: false,
    });

    render(
      <MemoryRouter>
        <CatchReportView reconciled={briefErrorOnly} afterData={null} onRetryReport={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Could not run the missed-items check/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Could not prepare a visit brief from your history/i)).toBeInTheDocument();
    expect(screen.getByText(/Active medicines and medicine clashes from your list were still checked/i)).toBeInTheDocument();

    render(
      <TranscriptView
        segments={[]}
        uncertainRanges={[{ segmentIndex: 0, startMs: 0, endMs: 8000, emptyFullPass: true }]}
        hasUntranscribedAudio
        canRetryMissingParts
        onRetryMissingParts={() => undefined}
      />,
    );
    expect(screen.getByText(/speech was heard in draft, retry missing parts to transcribe/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry missing parts" })).toBeInTheDocument();
  });

  it("offers Retry missing parts with progress at top (without bogus Retry report or failure message) when recording is untranscribed and avoids duplicates in Could not verify", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;
    const brief = (await store.listVisitBriefs(upcoming.id))[0]!;
    const activeMeds = await store.listMedicines({ activeOnly: true });
    const digest = await store.getHistoryDigest("body", { excludeVisitId: upcoming.id, beforeVisitAt: upcoming.at });
    const clashSummary = runVisitClashCheck({
      settings: { clashCheckEnabled: true },
      activeMedicines: activeMeds,
      transcriptSegments: [],
    });
    const untranscribedReport = reconcileCatchReport({
      brief,
      history: digest,
      transcriptSegments: [],
      clashSummary,
      aiCatch: null,
      hasUntranscribedParts: true,
      crisisDetected: false,
    });

    const onRetryMissing = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <CatchReportView
          reconciled={untranscribedReport}
          afterData={null}
          canRetryMissingParts
          onRetryMissingParts={onRetryMissing}
          onRetryReport={() => undefined}
        />
      </MemoryRouter>,
    );

    const topBanner = screen.getByTestId("untranscribed-top-banner");
    expect(within(topBanner).getByText(/The recording was not transcribed yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry report" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Could not check which items or medicines went unmentioned/i)).not.toBeInTheDocument();

    const topBtn = within(topBanner).getByRole("button", { name: "Retry missing parts" });
    await userEvent.click(topBtn);
    expect(onRetryMissing).toHaveBeenCalledTimes(1);

    // Every active medicine appears at most once in Could not verify (no duplicate brief card + Current medicines row)
    const unknownSection = screen.getByTestId("unknown-mention-section");
    const unknownRows = within(unknownSection).getAllByRole("listitem");
    expect(unknownRows.some((li) => /Visit brief — Current medicines/i.test(li.textContent ?? ""))).toBe(false);
    expect(unknownRows.filter((li) => /Current medicines.*Telma 40/i.test(li.textContent ?? ""))).toHaveLength(1);
    expect(unknownRows.filter((li) => /Current medicines.*Combiflam/i.test(li.textContent ?? ""))).toHaveLength(1);
    expect(unknownRows.filter((li) => /Current medicines.*Thyronorm/i.test(li.textContent ?? ""))).toHaveLength(1);

    // Retrying shows progress right inside the top card
    rerender(
      <MemoryRouter>
        <CatchReportView
          reconciled={untranscribedReport}
          afterData={null}
          canRetryMissingParts
          retryingMissingParts
          retryProgressText="Transcribing audio (0 of 1 parts)..."
          onRetryMissingParts={onRetryMissing}
          onRetryReport={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("retry-missing-progress")).toHaveTextContent(
      "Transcribing audio (0 of 1 parts)...",
    );
    expect(within(screen.getByTestId("untranscribed-top-banner")).getByRole("button", { name: "Retrying parts..." })).toBeDisabled();
  });
});
