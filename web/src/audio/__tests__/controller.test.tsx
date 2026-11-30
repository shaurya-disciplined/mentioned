import {
  mp3Magic,
  parseTaskRequest,
  VISIT_MAX_MS,
  wavMagic,
  type TaskRequestOf,
} from "@mentioned/core/contract";
import { createMemoryStore } from "@mentioned/core/store";
import { act, render } from "@testing-library/react";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type ApiClient, type FetchLike } from "../../api/client";
import { createIndexedDbStore } from "../../store/indexeddb-store";
import {
  createAudioController,
  UPLOAD_MAX_FILE_BYTES,
  type CaptureDependencies,
  type CaptureWorkletNodeLike,
} from "../controller";
import { encodePcmToMp3 } from "../mp3-encoder";
import { listRecoverableRecordings } from "../recording-store";
import { useAudioController } from "../use-audio-controller";
import { isValidWav16kMono } from "../wav";

function makeToneFloat32(sampleRate: number, seconds: number, amplitude = 0.35): Float32Array {
  const len = Math.round(sampleRate * seconds);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = Math.sin((2 * Math.PI * 330 * i) / sampleRate) * amplitude;
  }
  return out;
}

function makeFakeCaptureEnv(options?: {
  sampleRate?: number;
  appliedSettings?: MediaTrackSettings;
  decodeResult?: AudioBuffer;
  decodeError?: Error;
  onStopPortMessage?: (port: CaptureWorkletNodeLike["port"]) => void;
}) {
  const sampleRate = options?.sampleRate ?? 48_000;
  const trackListeners = new Map<string, Set<() => void>>();
  let trackStopped = false;
  let contextClosed = false;
  let workletDisconnected = false;
  let capturedConstraints: MediaStreamConstraints | null = null;
  let workletNode: CaptureWorkletNodeLike | null = null;
  const portMessages: unknown[] = [];

  let readyState: MediaStreamTrackState = "live";
  const track = {
    get readyState() {
      return readyState;
    },
    stop: vi.fn(() => {
      trackStopped = true;
      readyState = "ended";
    }),
    getSettings: vi.fn(
      () =>
        options?.appliedSettings ?? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate,
          channelCount: 1,
        },
    ),
    addEventListener: vi.fn((type: string, fn: () => void) => {
      let set = trackListeners.get(type);
      if (!set) {
        set = new Set();
        trackListeners.set(type, set);
      }
      set.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      trackListeners.get(type)?.delete(fn);
    }),
  } as unknown as MediaStreamTrack;

  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  } as unknown as MediaStream;

  const audioContext = {
    sampleRate,
    state: "running",
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => {
      contextClosed = true;
    }),
    audioWorklet: {
      addModule: vi.fn(async () => undefined),
    },
    decodeAudioData: vi.fn(async () => {
      if (options?.decodeError) throw options.decodeError;
      if (options?.decodeResult) return options.decodeResult;
      const tone = makeToneFloat32(44_100, 1.5, 0.3);
      return {
        sampleRate: 44_100,
        length: tone.length,
        duration: 1.5,
        numberOfChannels: 2,
        getChannelData: () => tone,
      } as unknown as AudioBuffer;
    }),
  } as unknown as AudioContext;

  const captureDeps: CaptureDependencies = {
    isSecureContext: () => true,
    getUserMedia: vi.fn(async (constraints) => {
      capturedConstraints = constraints;
      return stream;
    }),
    createAudioContext: () => audioContext,
    createWorkletNode: () => {
      workletNode = {
        port: {
          onmessage: null,
          postMessage: vi.fn((msg: unknown) => {
            portMessages.push(msg);
            const cmd = msg as { type?: string } | null;
            if (cmd?.type === "stop" && workletNode) {
              if (options?.onStopPortMessage) {
                options.onStopPortMessage(workletNode.port);
              } else {
                queueMicrotask(() => {
                  workletNode?.port.onmessage?.({
                    data: { type: "flushed" },
                  } as MessageEvent<{ type?: string; buffer?: ArrayBuffer }>);
                });
              }
            }
          }),
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          workletDisconnected = true;
        }),
      };
      return workletNode;
    },
  };

  return {
    captureDeps,
    getCapturedConstraints: () => capturedConstraints,
    isTrackStopped: () => trackStopped,
    isContextClosed: () => contextClosed,
    isWorkletDisconnected: () => workletDisconnected,
    getPortMessages: () => portMessages,
    pushFloat32: (samples: Float32Array) => {
      const copy = new Float32Array(samples);
      workletNode?.port.onmessage?.({
        data: { type: "pcm", buffer: copy.buffer },
      } as MessageEvent<{ type?: string; buffer?: ArrayBuffer }>);
    },
    emitTrackEnded: () => {
      for (const fn of trackListeners.get("ended") ?? []) fn();
    },
  };
}

function createContractCheckingApi(handlers: {
  liveStt?: (req: TaskRequestOf<"liveStt">, callIdx: number) => Promise<Response>;
  fullStt?: (req: TaskRequestOf<"fullStt">, callIdx: number) => Promise<Response>;
}): { api: ApiClient; liveRequests: TaskRequestOf<"liveStt">[]; fullRequests: TaskRequestOf<"fullStt">[] } {
  const liveRequests: TaskRequestOf<"liveStt">[] = [];
  const fullRequests: TaskRequestOf<"fullStt">[] = [];
  let liveCount = 0;
  let fullCount = 0;

  const fetchImpl: FetchLike = async (url, init) => {
    const body = init.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    if (url === "/api/stt/live") {
      const parsed = parseTaskRequest("liveStt", body);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error("Invalid liveStt request");
      liveRequests.push(parsed.data);
      const idx = liveCount;
      liveCount += 1;
      if (handlers.liveStt) return handlers.liveStt(parsed.data, idx);
      return new Response(JSON.stringify({ text: `chunk-${idx}` }), { status: 200 });
    }
    if (url === "/api/stt/full") {
      const parsed = parseTaskRequest("fullStt", body);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error("Invalid fullStt request");
      fullRequests.push(parsed.data);
      const idx = fullCount;
      fullCount += 1;
      if (handlers.fullStt) return handlers.fullStt(parsed.data, idx);
      return new Response(
        JSON.stringify({
          segments: [{ speaker: "patient", text: `full-${idx}`, startMs: 100, endMs: 900 }],
        }),
        { status: 200 },
      );
    }
    throw new Error(`Unexpected endpoint ${url}`);
  };

  return {
    api: createApiClient({ fetch: fetchImpl, timeoutMs: 5_000 }),
    liveRequests,
    fullRequests,
  };
}

describe("createAudioController", () => {
  it("configures Tell vs Visit constraints, reports applied settings, orders live replies, skips silence, and completes full pass", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const env = makeFakeCaptureEnv({
        sampleRate: 48_000,
        appliedSettings: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: 48_000,
          channelCount: 1,
        },
      });

      const store = createMemoryStore();
      await store.initialize();

      const { api, liveRequests, fullRequests } = createContractCheckingApi({
        liveStt: async (_req, idx) => {
          // Make chunk 0 resolve AFTER chunk 1 to test out-of-order arrival
          if (idx === 0) {
            await new Promise((r) => setTimeout(r, 35));
            return new Response(JSON.stringify({ text: "First part" }), { status: 200 });
          }
          return new Response(JSON.stringify({ text: "second part." }), { status: 200 });
        },
      });

      const controller = createAudioController({
        api,
        store,
        mode: "visit",
        language: "hinglish",
        liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
        mp3Encode: async (samples) => encodePcmToMp3(samples),
        captureDeps: env.captureDeps,
      });

      const started = await controller.start({
        mode: "visit",
        language: "hinglish",
        userMedicineNames: ["Paracetamol 650"],
      });
      expect(started).toBe(true);
      expect(env.getCapturedConstraints()).toEqual({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      expect(controller.getState().appliedTrackSettings).toEqual({
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        sampleRate: 48_000,
        channelCount: 1,
      });

      // Push 2.0s speech (chunk 0) -> 2.0s silence (chunk 1, skipped!) -> 1.2s speech (chunk 2)
      env.pushFloat32(makeToneFloat32(48_000, 2.0, 0.35));
      env.pushFloat32(new Float32Array(48_000 * 2.0));
      env.pushFloat32(makeToneFloat32(48_000, 1.2, 0.35));

      const fullResult = await controller.stop();
      expect(env.isTrackStopped()).toBe(true);
      expect(env.isContextClosed()).toBe(true);
      expect(env.isWorkletDisconnected()).toBe(true);

      // Verify silence was skipped in liveStt yet kept in total recording duration (~5.6s)
      expect(liveRequests.length).toBe(2);
      for (const req of liveRequests) {
        const wavBytes = new Uint8Array(Buffer.from(req.audioBase64, "base64"));
        expect(wavMagic(wavBytes)).toBe(true);
        expect(isValidWav16kMono(wavBytes)).toBe(true);
        expect(req.hints[0]).toBe("Paracetamol 650");
      }

      // Live transcript assembled in chunk order despite out-of-order replies
      expect(controller.getState().liveTranscript).toBe("First part second part.");

      // Full pass sent valid MP3 covering full duration including silence
      expect(fullRequests.length).toBe(1);
      const mp3Bytes = new Uint8Array(Buffer.from(fullRequests[0]!.audioBase64, "base64"));
      expect(mp3Magic(mp3Bytes)).toBe(true);
      expect(fullResult?.durationMs).toBeGreaterThanOrEqual(5_100);
      expect(fullResult?.partial).toBe(false);
      expect(fullResult?.segments[0]?.text).toBe("full-0");

      // Tell mode enables EC/NS/AGC
      const tellEnv = makeFakeCaptureEnv({
        appliedSettings: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const tellCtrl = createAudioController({
        api,
        mode: "tell",
        captureDeps: tellEnv.captureDeps,
      });
      await tellCtrl.start({ mode: "tell" });
      expect(tellEnv.getCapturedConstraints()).toEqual({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      await tellCtrl.cancel();
      expect(tellEnv.isTrackStopped()).toBe(true);
      controller.dispose();
      tellCtrl.dispose();

      expect(logSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("retries failed live chunks as visible gaps and keeps live transcript when full pass fails", async () => {
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    let failLive0 = true;
    let failFull = true;

    const { api } = createContractCheckingApi({
      liveStt: async (_req, idx) => {
        if (idx <= 1 && failLive0) {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "Busy", retryAfterSeconds: 0 } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ text: "Recovered live" }), { status: 200 });
      },
      fullStt: async () => {
        if (failFull) {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "Busy", retryAfterSeconds: 0 } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ segments: [{ speaker: "doctor", text: "Recovered full" }] }),
          { status: 200 },
        );
      },
    });

    const controller = createAudioController({
      api,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
      retryPolicy: { maxRetries: 1, baseBackoffMs: 1, sleep: async () => undefined },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller.start({ mode: "visit" });
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));

    const firstFull = await controller.stop();
    expect(controller.getState().liveFailedCount).toBe(1);
    expect(controller.getState().liveChunks[0]?.status).toBe("failed");
    expect(firstFull?.partial).toBe(true);
    expect(firstFull?.missingParts.length).toBe(1);

    // Retry the failed live chunk gap using retained audio
    failLive0 = false;
    await controller.retryFailedLiveChunks();
    expect(controller.getState().liveFailedCount).toBe(0);
    expect(controller.getState().liveTranscript).toBe("Recovered live");

    // Live transcript must remain intact even when full pass failed, and retryFullPass succeeds
    failFull = false;
    const retriedFull = await controller.retryFullPass();
    expect(retriedFull?.partial).toBe(false);
    expect(retriedFull?.segments[0]?.text).toBe("Recovered full");
    expect(controller.getState().liveTranscript).toBe("Recovered live");
    controller.dispose();
  });

  it("persists recording pages in IndexedDB and recovers live transcript and missing full pass after reload", async () => {
    const idbFactory = new IDBFactory();
    const store = createIndexedDbStore({
      dbName: "audio-recovery-test",
      indexedDB: idbFactory,
      IDBKeyRange,
    });
    await store.initialize();

    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    let failFull = true;
    const { api } = createContractCheckingApi({
      liveStt: async () => new Response(JSON.stringify({ text: "Saved live words" }), { status: 200 }),
      fullStt: async () => {
        if (failFull) {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "Busy" } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ segments: [{ speaker: "patient", text: "Recovered after reload" }] }),
          { status: 200 },
        );
      },
    });

    const controller1 = createAudioController({
      api,
      store,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
      retryPolicy: { maxRetries: 0, sleep: async () => undefined },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller1.start({ mode: "visit", ownerKind: "visit", ownerId: "vis-1" });
    const recId = controller1.getState().recordingId!;
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));
    const failedPass = await controller1.stop();
    expect(failedPass?.partial).toBe(true);
    controller1.dispose();

    // Simulate reload with fresh controller reading same IndexedDB store
    failFull = false;
    const controller2 = createAudioController({
      api,
      store,
      mode: "visit",
      mp3Encode: async (samples) => encodePcmToMp3(samples),
    });
    const recovered = await controller2.recoverRecording(recId);
    expect(recovered).toBe(true);
    expect(controller2.getState().liveTranscript).toBe("Saved live words");
    expect(controller2.getState().fullPassStatus).toBe("failed");

    const finished = await controller2.retryFullPass();
    expect(finished?.partial).toBe(false);
    expect(finished?.segments[0]?.text).toBe("Recovered after reload");
    controller2.dispose();
  });

  it("excludes paused time from elapsed time and keeps audio if device is lost mid-recording", async () => {
    let clock = 1_000;
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const { api } = createContractCheckingApi({});

    const controller = createAudioController({
      api,
      mode: "visit",
      now: () => clock,
      captureDeps: env.captureDeps,
    });

    await controller.start({ mode: "visit" });
    clock += 1_500;
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.3));
    await controller.pause();
    expect(controller.getState().status).toBe("paused");
    expect(controller.getState().elapsedMs).toBe(1_500);

    // 10 seconds pass while paused — elapsedMs must NOT advance
    clock += 10_000;
    await controller.resume();
    expect(controller.getState().status).toBe("recording");
    clock += 500;
    env.pushFloat32(makeToneFloat32(16_000, 0.5, 0.3));

    // Device disconnects mid-recording
    env.emitTrackEnded();
    await new Promise((r) => setTimeout(r, 20));

    expect(controller.getState().error?.code).toBe("device_lost");
    expect(controller.getState().elapsedMs).toBe(2_000);
    expect(controller.getState().hasRecordedAudio).toBe(true);
    expect(env.isTrackStopped()).toBe(true);
    expect(env.isContextClosed()).toBe(true);
    controller.dispose();
  });

  it("maps permission_denied, no_microphone, insecure_context, and unsupported_browser cleanly", async () => {
    const insecure = createAudioController({
      captureDeps: { isSecureContext: () => false },
    });
    expect(await insecure.start()).toBe(false);
    expect(insecure.getState().error?.code).toBe("insecure_context");

    const denied = createAudioController({
      captureDeps: {
        isSecureContext: () => true,
        getUserMedia: async () => {
          throw new DOMException("Denied", "NotAllowedError");
        },
        createAudioContext: () => ({}) as AudioContext,
        createWorkletNode: () => ({}) as CaptureWorkletNodeLike,
      },
    });
    expect(await denied.start()).toBe(false);
    expect(denied.getState().error?.code).toBe("permission_denied");

    const noMic = createAudioController({
      captureDeps: {
        isSecureContext: () => true,
        getUserMedia: async () => {
          throw new DOMException("No mic", "NotFoundError");
        },
        createAudioContext: () => ({}) as AudioContext,
        createWorkletNode: () => ({}) as CaptureWorkletNodeLike,
      },
    });
    expect(await noMic.start()).toBe(false);
    expect(noMic.getState().error?.code).toBe("no_microphone");

    const unsupported = createAudioController({
      captureDeps: {
        isSecureContext: () => true,
        getUserMedia: undefined,
      },
    });
    // In jsdom navigator.mediaDevices is absent
    expect(await unsupported.start()).toBe(false);
    expect(unsupported.getState().error?.code).toBe("unsupported_browser");
  });

  it("handles upload decoding, format conversion to MP3 only, and typed upload errors", async () => {
    const env = makeFakeCaptureEnv();
    const { api, fullRequests } = createContractCheckingApi({});
    const controller = createAudioController({
      api,
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    // Empty file
    const emptyBlob = new Blob([], { type: "audio/mp3" });
    expect(await controller.transcribeUpload(emptyBlob)).toBeNull();
    expect(controller.getState().error?.code).toBe("empty_file");

    // Unsupported MIME type
    const imageBlob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    expect(await controller.transcribeUpload(imageBlob)).toBeNull();
    expect(controller.getState().error?.code).toBe("unsupported_format");

    // Too large
    const hugeFake = {
      size: UPLOAD_MAX_FILE_BYTES + 1,
      type: "audio/mp3",
      name: "big.mp3",
      arrayBuffer: async () => new ArrayBuffer(0),
    } as unknown as File;
    expect(await controller.transcribeUpload(hugeFake)).toBeNull();
    expect(controller.getState().error?.code).toBe("file_too_large");

    // Too long (> 20 min)
    const tooLongEnv = makeFakeCaptureEnv({
      decodeResult: {
        sampleRate: 16_000,
        length: 16_000 * 1205,
        duration: VISIT_MAX_MS / 1000 + 5,
        numberOfChannels: 1,
        getChannelData: () => new Float32Array(16_000),
      } as unknown as AudioBuffer,
    });
    const tooLongCtrl = createAudioController({
      api,
      captureDeps: tooLongEnv.captureDeps,
    });
    const oggBlob = new Blob([new Uint8Array([0x4f, 0x67, 0x67, 0x53])], { type: "audio/ogg" });
    expect(await tooLongCtrl.transcribeUpload(oggBlob)).toBeNull();
    expect(tooLongCtrl.getState().error?.code).toBe("too_long");

    // Valid upload (e.g., m4a): original bytes never leave the browser; MP3 goes to fullStt
    const m4aBytes = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]);
    const m4aFile = new Blob([m4aBytes], { type: "audio/mp4" });
    const uploaded = await controller.transcribeUpload(Object.assign(m4aFile, { name: "visit.m4a" }));
    expect(uploaded).not.toBeNull();
    expect(fullRequests.length).toBe(1);
    const sentBytes = new Uint8Array(Buffer.from(fullRequests[0]!.audioBase64, "base64"));
    expect(mp3Magic(sentBytes)).toBe(true);
    expect(sentBytes.slice(0, 8)).not.toEqual(m4aBytes);

    controller.dispose();
    tooLongCtrl.dispose();
  });

  it("handles double start, start while stopping, and React StrictMode unmount cleanly", async () => {
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const { api } = createContractCheckingApi({});
    const controller = createAudioController({
      api,
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    const [s1, s2] = await Promise.all([controller.start(), controller.start()]);
    expect(s1).toBe(true);
    expect(s2).toBe(true);
    expect(env.captureDeps.getUserMedia).toHaveBeenCalledTimes(1);

    env.pushFloat32(makeToneFloat32(16_000, 1.0, 0.2));
    const stopping = controller.stop();
    const restarted = await controller.start();
    await stopping;
    expect(restarted).toBe(true);
    expect(env.captureDeps.getUserMedia).toHaveBeenCalledTimes(2);
    await controller.cancel();
    controller.dispose();

    // React StrictMode + unmount during active recording
    const hookEnv = makeFakeCaptureEnv({ sampleRate: 16_000 });
    let capturedCtrl: ReturnType<typeof useAudioController>["controller"] | null = null;

    function TestHarness() {
      const { state, controller: ctrl } = useAudioController({
        api,
        store: createMemoryStore(),
        captureDeps: hookEnv.captureDeps,
      });
      capturedCtrl = ctrl;
      return <div data-status={state.status} />;
    }

    const view = render(
      <StrictMode>
        <TestHarness />
      </StrictMode>,
    );

    await act(async () => {
      await capturedCtrl!.start();
    });
    expect(capturedCtrl!.getState().status).toBe("recording");

    view.unmount();
    expect(hookEnv.isTrackStopped()).toBe(true);
    expect(hookEnv.isContextClosed()).toBe(true);
  });

  it("preserves recorded visit audio on StrictMode unmount and only deletes on explicit cancel()", async () => {
    const idbFactory = new IDBFactory();
    const store = createIndexedDbStore({
      dbName: "unmount-preserve-test",
      indexedDB: idbFactory,
      IDBKeyRange,
    });
    await store.initialize();

    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const { api } = createContractCheckingApi({});
    let capturedCtrl: ReturnType<typeof useAudioController>["controller"] | null = null;

    function TestScreen() {
      const { state, controller } = useAudioController({
        api,
        store,
        mode: "visit",
        mp3Encode: async (samples) => encodePcmToMp3(samples),
        captureDeps: env.captureDeps,
      });
      capturedCtrl = controller;
      return <div data-status={state.status} />;
    }

    const view = render(
      <StrictMode>
        <TestScreen />
      </StrictMode>,
    );

    // Controller remains usable after StrictMode mount->cleanup->remount cycle
    let started = false;
    await act(async () => {
      started = await capturedCtrl!.start({
        mode: "visit",
        ownerKind: "visit",
        ownerId: "vis-unmount",
      });
    });
    expect(started).toBe(true);

    const recId = capturedCtrl!.getState().recordingId!;
    env.pushFloat32(makeToneFloat32(16_000, 1.4, 0.3));

    // Unmounting mid-recording releases hardware but MUST flush & preserve audio in IndexedDB
    view.unmount();
    await new Promise((r) => setTimeout(r, 40));
    expect(env.isTrackStopped()).toBe(true);
    expect(env.isContextClosed()).toBe(true);

    const saved = await listRecoverableRecordings(store, "vis-unmount", "visit");
    expect(saved.length).toBe(1);
    expect(saved[0]!.recordingId).toBe(recId);
    expect(saved[0]!.durationMs).toBeGreaterThanOrEqual(1_300);

    // Explicit cancel() deletes persisted audio
    const ctrl2 = createAudioController({ api, store });
    expect(await ctrl2.recoverRecording(recId)).toBe(true);
    await ctrl2.cancel();
    expect(await store.getAudio(recId)).toBeUndefined();
    ctrl2.dispose();
  });

  it("refuses upload/recover while capture is active and refuses start() while full pass is processing", async () => {
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    let releaseFull!: () => void;
    const fullGate = new Promise<void>((resolve) => {
      releaseFull = resolve;
    });

    const { api } = createContractCheckingApi({
      fullStt: async () => {
        await fullGate;
        return new Response(
          JSON.stringify({ segments: [{ speaker: "patient", text: "Upload completed safely." }] }),
          { status: 200 },
        );
      },
    });

    const controller = createAudioController({
      api,
      mode: "visit",
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller.start({ mode: "visit" });
    env.pushFloat32(makeToneFloat32(16_000, 1.0, 0.3));

    // Upload & recover must fail with operation_in_progress without touching active mic
    const uploadBlocked = await controller.transcribeUpload(
      new Blob([new Uint8Array([1, 2, 3, 4])], { type: "audio/wav" }),
    );
    expect(uploadBlocked).toBeNull();
    expect(controller.getState().error?.code).toBe("operation_in_progress");
    expect(controller.getState().status).toBe("recording");
    expect(env.isTrackStopped()).toBe(false);

    const recoverBlocked = await controller.recoverRecording("audm-missing");
    expect(recoverBlocked).toBe(false);
    expect(controller.getState().error?.code).toBe("operation_in_progress");
    expect(controller.getState().status).toBe("recording");
    expect(env.isTrackStopped()).toBe(false);

    await controller.cancel();

    // Now start an upload full pass and verify start() cannot abort it while processing
    const uploadPromise = controller.transcribeUpload(
      Object.assign(new Blob([new Uint8Array(64)], { type: "audio/wav" }), { name: "visit.wav" }),
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(controller.getState().status).toBe("processing");

    const startBlocked = await controller.start({ mode: "visit" });
    expect(startBlocked).toBe(false);
    expect(controller.getState().error?.code).toBe("operation_in_progress");
    expect(controller.getState().status).toBe("processing");

    releaseFull();
    const uploadResult = await uploadPromise;
    expect(uploadResult?.segments[0]?.text).toBe("Upload completed safely.");
    expect(controller.getState().status).toBe("ready");
    controller.dispose();
  });

  it("finishes recording and runs full pass when stop() is called after device_lost", async () => {
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const { api, fullRequests } = createContractCheckingApi({});

    const controller = createAudioController({
      api,
      mode: "visit",
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller.start({ mode: "visit" });
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));
    env.emitTrackEnded();
    await new Promise((r) => setTimeout(r, 20));

    expect(controller.getState().status).toBe("error");
    expect(controller.getState().error?.code).toBe("device_lost");
    expect(controller.getState().hasRecordedAudio).toBe(true);

    const result = await controller.stop();
    expect(result).not.toBeNull();
    expect(fullRequests.length).toBe(1);
    expect(controller.getState().status).toBe("ready");
    expect(result?.segments[0]?.text).toBe("full-0");
    controller.dispose();
  });

  it("discovers saved recordings by ownerId without knowing recordingId and retries failed full pass", async () => {
    const idbFactory = new IDBFactory();
    const store = createIndexedDbStore({
      dbName: "owner-recovery-test",
      indexedDB: idbFactory,
      IDBKeyRange,
    });
    await store.initialize();

    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    let failFull = true;
    const { api } = createContractCheckingApi({
      liveStt: async () => new Response(JSON.stringify({ text: "Kept live phrase" }), { status: 200 }),
      fullStt: async () => {
        if (failFull) {
          return new Response(JSON.stringify({ error: { code: "ai_busy", message: "Busy" } }), {
            status: 503,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({ segments: [{ speaker: "doctor", text: "Retried full pass" }] }),
          { status: 200 },
        );
      },
    });

    const controller1 = createAudioController({
      api,
      store,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
      retryPolicy: { maxRetries: 0, sleep: async () => undefined },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller1.start({ mode: "visit", ownerKind: "visit", ownerId: "vis-owner-99" });
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));
    await controller1.stop();
    controller1.dispose();

    // New controller does NOT know the recordingId; finds it via ownerId
    failFull = false;
    const controller2 = createAudioController({
      api,
      store,
      mode: "visit",
      mp3Encode: async (samples) => encodePcmToMp3(samples),
    });
    const list = await controller2.listRecoverableRecordings("vis-owner-99", "visit");
    expect(list.length).toBe(1);
    expect(list[0]!.hasPendingFullPass).toBe(true);
    expect(list[0]!.liveTranscript).toBe("Kept live phrase");

    expect(await controller2.recoverRecording(list[0]!.recordingId)).toBe(true);
    const retried = await controller2.retryFullPass();
    expect(retried?.partial).toBe(false);
    expect(retried?.segments[0]?.text).toBe("Retried full pass");
    expect(controller2.getState().liveTranscript).toBe("Kept live phrase");
    controller2.dispose();
  });

  it("waits for explicit worklet flushed ack on stop so final partial PCM block is never lost", async () => {
    const env = makeFakeCaptureEnv({
      sampleRate: 16_000,
      onStopPortMessage: (port) => {
        // First an in-flight earlier block arrives, then the final partial block, THEN explicit flushed ack
        setTimeout(() => {
          const block1 = makeToneFloat32(16_000, 0.8, 0.35);
          port.onmessage?.({
            data: { type: "pcm", buffer: block1.buffer },
          } as MessageEvent<{ type?: string; buffer?: ArrayBuffer }>);
        }, 10);
        setTimeout(() => {
          const block2 = makeToneFloat32(16_000, 0.9, 0.35);
          port.onmessage?.({
            data: { type: "pcm", buffer: block2.buffer },
          } as MessageEvent<{ type?: string; buffer?: ArrayBuffer }>);
          port.onmessage?.({
            data: { type: "flushed" },
          } as MessageEvent<{ type?: string; buffer?: ArrayBuffer }>);
        }, 25);
      },
    });

    const { api, liveRequests } = createContractCheckingApi({});
    const controller = createAudioController({
      api,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller.start({ mode: "visit" });
    env.pushFloat32(makeToneFloat32(16_000, 0.5, 0.35));

    const result = await controller.stop();
    // Total audio: 0.5s + 0.8s + 0.9s = 2.2s (~2200ms). Without waiting for flushed ack, block2 was lost!
    expect(result?.durationMs).toBeGreaterThanOrEqual(2_150);
    expect(liveRequests.length).toBeGreaterThanOrEqual(1);
    controller.dispose();
  });

  it("sends -30 dB quiet speech to liveStt while skipping faint noise floor", async () => {
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const { api, liveRequests } = createContractCheckingApi({});
    const controller = createAudioController({
      api,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_200, maxChunkMs: 1_500 },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });

    await controller.start({ mode: "visit" });
    // Chunk 0: 1.0s faint noise floor (~0.0012 peak) -> cuts at 1.0s, must be skipped
    const noise = new Float32Array(16_000);
    for (let i = 0; i < noise.length; i += 1) {
      noise[i] = Math.sin(i * 1.9) * 0.0012;
    }
    env.pushFloat32(noise);

    // Chunk 1: 1.0s speech-level waveform attenuated by 30 dB (0.35 * 10^(-30/20) ~= 0.011 peak) -> MUST be sent
    const atten30dB = Math.pow(10, -30 / 20);
    env.pushFloat32(makeToneFloat32(16_000, 1.0, 0.35 * atten30dB));

    await controller.stop();
    expect(liveRequests.length).toBe(1);
    expect(controller.getState().liveChunks[0]?.status).toBe("skipped_silence");
    expect(controller.getState().liveChunks[1]?.status).toBe("done");
    controller.dispose();
  });

  it("re-runs empty full-pass spans with live activity on retry including after reload, and resolves confirmed-silent spans out of unknown", async () => {
    const store = createMemoryStore();
    await store.initialize();
    let fullCalls = 0;
    let replyWithSpeechOnRetry = true;
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/stt/live") {
          return new Response(JSON.stringify({ text: "Doctor said take Telma" }), { status: 200 });
        }
        if (url === "/api/stt/full") {
          fullCalls += 1;
          if (fullCalls === 1) {
            return new Response(JSON.stringify({ segments: [] }), { status: 200 });
          }
          if (replyWithSpeechOnRetry) {
            return new Response(
              JSON.stringify({ segments: [{ speaker: "doctor", text: "Continue Telma 40 daily." }] }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ segments: [] }), { status: 200 });
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const controller1 = createAudioController({
      api,
      store,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });
    await controller1.start({ mode: "visit", ownerKind: "visit", ownerId: "vis-empty" });
    const recId = controller1.getState().recordingId!;
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));
    const firstPass = await controller1.stop();
    expect(firstPass?.emptySpans).toHaveLength(1);
    expect(controller1.getState().fullPassStatus).toBe("partial");
    controller1.dispose();

    // Reload: listRecoverableRecordings still flags it pending and recoverRecording keeps it partial
    const summaries = await listRecoverableRecordings(store, "vis-empty", "visit");
    expect(summaries[0]?.hasPendingFullPass).toBe(true);

    const controller2 = createAudioController({
      api,
      store,
      mode: "visit",
      mp3Encode: async (samples) => encodePcmToMp3(samples),
    });
    expect(await controller2.recoverRecording(recId)).toBe(true);
    expect(controller2.getState().fullPassStatus).toBe("partial");
    expect(controller2.getState().fullPassResult?.emptySpans).toHaveLength(1);

    // Retry recovers real transcript
    const recovered = await controller2.retryFullPass();
    expect(fullCalls).toBe(2);
    expect(recovered?.segments[0]?.text).toBe("Continue Telma 40 daily.");
    expect(recovered?.emptySpans).toEqual([]);
    expect(controller2.getState().fullPassStatus).toBe("done");
    controller2.dispose();

    // Now test confirmed silent stretch: retry returns [] again -> resolves out of partial/emptySpans
    fullCalls = 0;
    replyWithSpeechOnRetry = false;
    const controller3 = createAudioController({
      api,
      store,
      mode: "visit",
      liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
      mp3Encode: async (samples) => encodePcmToMp3(samples),
      captureDeps: env.captureDeps,
    });
    await controller3.start({ mode: "visit", ownerKind: "visit", ownerId: "vis-silent-confirm" });
    env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));
    await controller3.stop();
    expect(controller3.getState().fullPassStatus).toBe("partial");

    const retriedSilent = await controller3.retryFullPass();
    expect(fullCalls).toBe(2);
    expect(retriedSilent?.emptySpans).toEqual([]);
    expect(controller3.getState().fullPassStatus).toBe("done");
    const silentSummaries = await listRecoverableRecordings(store, "vis-silent-confirm", "visit");
    expect(silentSummaries[0]?.hasPendingFullPass).toBe(false);
    controller3.dispose();
  });

  describe("stop with a live chunk still in flight", () => {
    async function recordAndStop(mode: "tell" | "visit", full: "words" | "empty" | "fails") {
      const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
      let releaseLive: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        releaseLive = resolve;
      });
      const { api, liveRequests, fullRequests } = createContractCheckingApi({
        liveStt: async () => {
          await gate;
          return new Response(JSON.stringify({ text: "Live words" }), { status: 200 });
        },
        fullStt: async () =>
          full === "fails"
            ? new Response(JSON.stringify({ error: { code: "ai_busy", message: "Busy", retryAfterSeconds: 0 } }), {
                status: 503,
                headers: { "content-type": "application/json" },
              })
            : new Response(
                JSON.stringify({ segments: full === "words" ? [{ speaker: "patient", text: "Full words" }] : [] }),
                { status: 200 },
              ),
      });
      const controller = createAudioController({
        api,
        mode,
        liveChunking: { minChunkMs: 1_000, targetChunkMs: 1_500, maxChunkMs: 2_000 },
        retryPolicy: { maxRetries: 1, baseBackoffMs: 1, sleep: async () => undefined },
        mp3Encode: async (samples) => encodePcmToMp3(samples),
        captureDeps: env.captureDeps,
      });
      await controller.start({ mode, enableFullPass: true });
      env.pushFloat32(makeToneFloat32(16_000, 1.5, 0.35));
      let settled = false;
      const stopped = controller.stop().then((result) => {
        settled = true;
        return result;
      });
      await vi.waitFor(() => expect(liveRequests.length).toBe(1));
      return { controller, stopped, fullRequests, releaseLive, isSettled: () => settled };
    }
    const pause = () => new Promise((resolve) => setTimeout(resolve, 150));

    it("does not make a chat wait for live once the full pass has the words", async () => {
      const run = await recordAndStop("tell", "words");
      const result = await run.stopped;
      expect(result?.segments[0]?.text).toBe("Full words");
      expect(run.controller.getState().fullPassStatus).toBe("done");
      run.releaseLive();
      run.controller.dispose();
    });

    it("still waits for live as evidence when the full pass comes back empty", async () => {
      const run = await recordAndStop("tell", "empty");
      await vi.waitFor(() => expect(run.fullRequests.length).toBeGreaterThan(0));
      await pause();
      expect(run.isSettled()).toBe(false);
      run.releaseLive();
      await run.stopped;
      expect(run.controller.getState().fullPassStatus).toBe("partial");
      run.controller.dispose();
    });

    it("still waits for live as the fallback when the full pass fails", async () => {
      const run = await recordAndStop("tell", "fails");
      await vi.waitFor(() => expect(run.fullRequests.length).toBeGreaterThan(0));
      await pause();
      expect(run.isSettled()).toBe(false);
      run.releaseLive();
      await run.stopped;
      expect(run.controller.getState().liveTranscript).toBe("Live words");
      run.controller.dispose();
    });

    it("leaves visits alone: live finishes before the full pass starts", async () => {
      const run = await recordAndStop("visit", "words");
      await pause();
      expect(run.fullRequests.length).toBe(0);
      run.releaseLive();
      const result = await run.stopped;
      expect(result?.segments[0]?.text).toBe("Full words");
      run.controller.dispose();
    });
  });

  it("finishes queued live chunks when a recording is resumed", async () => {
    const idbFactory = new IDBFactory();
    const store = createIndexedDbStore({
      dbName: "audio-resume-pending",
      indexedDB: idbFactory,
      IDBKeyRange,
    });
    await store.initialize();
    const env = makeFakeCaptureEnv({ sampleRate: 16_000 });
    const gate: { open: ((response: Response) => void) | null } = { open: null };
    const { api } = createContractCheckingApi({
      liveStt: async (_req, idx) => {
        if (idx === 0) {
          return new Promise((resolve) => {
            gate.open = resolve;
          });
        }
        return new Response(JSON.stringify({ text: "Finished after return" }), { status: 200 });
      },
    });
    const controller1 = createAudioController({
      api,
      store,
      mode: "tell",
      liveChunking: { minChunkMs: 500, targetChunkMs: 800, maxChunkMs: 1_000 },
      retryPolicy: { maxRetries: 0, sleep: async () => undefined },
      captureDeps: env.captureDeps,
    });
    await controller1.start({ mode: "tell", enableFullPass: false, ownerKind: "tell", ownerId: "tell-1" });
    const recordingId = controller1.getState().recordingId;
    expect(recordingId).toBeTruthy();
    env.pushFloat32(makeToneFloat32(16_000, 1.2, 0.35));
    for (let i = 0; i < 30 && gate.open === null; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(gate.open).not.toBeNull();
    await controller1.teardown();

    const controller2 = createAudioController({
      api,
      store,
      mode: "tell",
      retryPolicy: { maxRetries: 0, sleep: async () => undefined },
    });
    expect(await controller2.recoverRecording(recordingId ?? "", { resumePending: true })).toBe(true);
    expect(controller2.getState().liveTranscript).toContain("Finished after return");
    expect(controller2.getState().liveFailedCount).toBe(0);
    gate.open?.(new Response(JSON.stringify({ text: "late" }), { status: 200 }));
    controller1.dispose();
    controller2.dispose();
  });
});
