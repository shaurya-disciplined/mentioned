import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { encodeBase64, type TaskRequestOf } from "@mentioned/core/contract";
import { useEffect, useState } from "react";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import type { AudioControllerState, StartRecordingOptions } from "../../audio";
import type { InterviewMic, InterviewPass } from "../shared/interview";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen, sampleStore } from "../test-utils";
import { MindCheckInInterview } from "./mind-checkin";
import { resetMindSession } from "./mind-session";

type Store = Awaited<ReturnType<typeof freshStore>>;

const WAV = encodeBase64(
  Uint8Array.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
  ]),
);

function idleMic(): AudioControllerState {
  return {
    status: "idle",
    mode: "tell",
    recordingId: null,
    elapsedMs: 0,
    level: 0,
    peakLevel: 0,
    appliedTrackSettings: null,
    liveChunks: [],
    liveTranscript: "",
    livePendingCount: 0,
    liveFailedCount: 0,
    fullPassStatus: "idle",
    fullPassProgress: { completed: 0, total: 0 },
    fullPassResult: null,
    hasRecordedAudio: false,
    maxDurationReached: false,
    error: null,
  };
}

type Control = {
  state: AudioControllerState;
  set: (next: AudioControllerState) => void;
  starts: StartRecordingOptions[];
  deny: boolean;
  discards: number;
  pass?: InterviewPass;
  onRetry?: () => void | Promise<void>;
};

type Live = {
  snapshot: () => AudioControllerState;
  subscribe: (listener: (next: AudioControllerState) => void) => () => void;
  noteStart: (options: StartRecordingOptions) => void;
  denied: () => boolean;
  apply: (next: AudioControllerState) => void;
  retry: () => void | Promise<void>;
  discard: () => void;
  pass: () => InterviewPass | undefined;
};

function makeControl(): Control {
  return { state: idleMic(), set: () => undefined, starts: [], deny: false, discards: 0 };
}

function attach(control: Control): Live {
  let view = control.state;
  const listeners = new Set<(next: AudioControllerState) => void>();
  control.set = (next) => {
    control.state = next;
    view = next;
    for (const listener of listeners) listener(next);
  };
  return {
    snapshot: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    noteStart: (options) => {
      control.starts.push(options);
    },
    denied: () => control.deny,
    apply: (next) => control.set(next),
    retry: () => control.onRetry?.(),
    discard: () => {
      control.discards += 1;
    },
    pass: () => control.pass,
  };
}

function Probe({ live }: { live: Live }) {
  const [view, setView] = useState(() => live.snapshot());
  useEffect(() => live.subscribe(setView), [live]);
  const mic: InterviewMic = {
    view,
    getSnapshot: () => live.snapshot(),
    start: async (options) => {
      live.noteStart(options);
      if (live.denied()) {
        live.apply({
          ...live.snapshot(),
          status: "error",
          error: { code: "permission_denied", message: "Microphone permission was denied." },
        });
        return false;
      }
      live.apply({ ...live.snapshot(), status: "recording", liveTranscript: "", error: null });
      return true;
    },
    stop: async () => {
      const before = live.snapshot();
      live.apply({ ...before, status: "idle" });
      const scripted = live.pass();
      if (scripted) return scripted;
      const text = before.liveTranscript.trim();
      if (before.liveFailedCount > 0 || before.fullPassStatus === "failed" || before.fullPassStatus === "partial") {
        return { outcome: "failed", transcript: text };
      }
      return text ? { outcome: "done", transcript: text } : { outcome: "empty", transcript: "" };
    },
    retryFailed: async () => {
      await live.retry();
      const scripted = live.pass();
      if (scripted) return scripted;
      const text = live.snapshot().liveTranscript.trim();
      return text ? { outcome: "done", transcript: text } : { outcome: "empty", transcript: "" };
    },
    discardRecording: async () => {
      live.discard();
    },
  };
  return <MindCheckInInterview mic={mic} />;
}

function renderMind(store: Store, api: ReturnType<typeof apiFrom>, control = makeControl()) {
  const view = renderScreen(<Probe live={attach(control)} />, { store, api, section: "mind", path: "/mind" });
  return { ...view, control };
}

beforeEach(() => {
  resetMindSession();
});

describe("mind check-in", () => {
  it("runs a spoken and typed check-in, saves with themes and summary, and supports edit and delete", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    const requests: TaskRequestOf<"mindTurn">[] = [];
    const api = apiFrom(async (url, init) => {
      if (url === "/api/mind/turn") {
        const body = JSON.parse(String(init?.body)) as TaskRequestOf<"mindTurn">;
        requests.push(body);
        if (body.turns.filter((t) => t.role === "user").length < 2) {
          return jsonResponse(200, {
            safety: { crisis: false },
            outcome: { done: false, question: "How did you sleep last night?" },
          });
        }
        return jsonResponse(200, {
          safety: { crisis: false },
          outcome: {
            done: true,
            checkIn: {
              mood: "tired and tense",
              sleep: "5 hours",
              energy: "low",
              stress: "high",
              themes: ["work stress", "sleep"],
              whatHappened: "Late release kept me awake.",
              summary: "A short 5-hour night after a late release left energy low.",
            },
          },
        });
      }
      return jsonResponse(200, { ai: true, voice: false });
    });

    const { control } = renderMind(store, api);
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    expect(control.starts[0]?.ownerKind).toBe("mind");
    expect(control.starts[0]?.userMedicineNames).toBeUndefined();

    control.pass = { outcome: "done", transcript: "Feeling drained from a late work release." };
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("How did you sleep last night?")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Only slept 5 hours");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(
      await screen.findByRole("heading", { name: "A short 5-hour night after a late release left energy low." }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your words" })).not.toBeInTheDocument();
    expect(await screen.findByText("tired and tense")).toBeInTheDocument();
    expect(screen.getByText("work stress, sleep")).toBeInTheDocument();
    expect(requests).toHaveLength(2);

    const saved = await store.listMindCheckIns();
    expect(saved).toHaveLength(1);
    expect(saved[0]?.themes).toEqual(["work stress", "sleep"]);
    expect((await store.listMindThemes()).map((t) => t.name)).toEqual(["sleep", "work stress"]);

    // Edit check-in
    await user.click(screen.getByRole("button", { name: "Edit this check-in" }));
    const summaryInput = screen.getByRole("textbox", { name: "Summary" });
    await user.clear(summaryInput);
    await user.type(summaryInput, "Slept 5 hours after late work release.");
    const themesInput = screen.getByRole("textbox", { name: "Themes (comma-separated)" });
    await user.clear(themesInput);
    await user.type(themesInput, "sleep, boundaries");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("heading", { name: "Slept 5 hours after late work release." })).toBeInTheDocument();
    expect((await store.listMindThemes()).map((t) => t.name)).toEqual(["boundaries", "sleep"]);

    // Delete check-in
    await user.click(screen.getByRole("button", { name: "Delete this check-in" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(await store.listMindCheckIns()).toHaveLength(0));
    expect(screen.getByText("Feeling drained from a late work release.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Another check-in" }));
    expect(screen.queryByText("Feeling drained from a late work release.")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
  });

  it("keeps words when AI is busy, allows retry or plain note save, and explains denied mic", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    let busy = true;
    const api = apiFrom(async (url) => {
      if (url === "/api/mind/turn") {
        if (busy) return busyResponse();
        return jsonResponse(200, {
          safety: { crisis: false },
          outcome: { done: false, question: "What felt heaviest today?" },
        });
      }
      return jsonResponse(200, { ai: false, voice: false });
    });

    const control = makeControl();
    control.deny = true;
    renderMind(store, api, control);
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    expect(await screen.findByText("The microphone could not be used. You can type what you want to say.")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Head feels foggy");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/AI is busy/)).toBeInTheDocument();
    expect(screen.getByText("Head feels foggy")).toBeInTheDocument();

    busy = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("What felt heaviest today?")).toBeInTheDocument();

    busy = true;
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Skipped lunch");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/Your words are still here/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save as a plain note" }));
    await waitFor(async () => expect(await store.listMindCheckIns()).toHaveLength(1));
    const checkIns = await store.listMindCheckIns();
    expect(checkIns[0]?.summary).toContain("Head feels foggy");
    expect(checkIns[0]?.summary).toContain("Skipped lunch");
  });

  it("speaks questions only when voice is available and pauses on crisis with continue, save note, or stop", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.updateSettings({ language: "hinglish", voiceEnabled: true }, NOW);
    let voiceCalls = 0;
    let turn = 0;
    const previousIdb = globalThis.indexedDB;
    globalThis.indexedDB = new IDBFactory();
    try {
      const api = apiFrom(async (url, init) => {
        if (url === "/api/status") return jsonResponse(200, { ai: true, voice: true });
        if (url === "/api/voice") {
          voiceCalls += 1;
          return jsonResponse(200, { mimeType: "audio/wav", audioBase64: WAV });
        }
        if (url === "/api/safety/screen") {
          const body = JSON.parse(String(init?.body)) as TaskRequestOf<"safetyScreen">;
          return jsonResponse(200, { crisis: /jeene|die/i.test(body.text) });
        }
        if (url === "/api/mind/turn") {
          turn += 1;
          if (turn === 1) {
            return jsonResponse(200, {
              safety: { crisis: true },
              outcome: { done: false, question: "Kab se aisa lag raha hai?" },
            });
          }
          return jsonResponse(200, {
            safety: { crisis: true },
            outcome: { done: false, question: "Neend kaisi rahi?" },
          });
        }
        return busyResponse();
      });

      const first = renderMind(store, api);
      await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Mujhe ab jeene ka mann nahi karta");
      await user.click(screen.getByRole("button", { name: "Send" }));

      expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
      expect(screen.getByText(/Yeh baat share karne ke liye shukriya/)).toBeInTheDocument();
      expect(screen.queryByText("Kab se aisa lag raha hai?")).not.toBeInTheDocument();
      expect(voiceCalls).toBe(0);

      // Leave and return while paused
      first.unmount();
      renderMind(store, api);
      expect(await screen.findByText(/Yeh baat share karne ke liye shukriya/)).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Help is available" })).toBeInTheDocument();

      // Continue shows stashed question and speaks it
      await user.click(screen.getByRole("button", { name: "Continue" }));
      expect(await screen.findByText("Kab se aisa lag raha hai?")).toBeInTheDocument();
      expect(await screen.findByLabelText("Spoken question")).toBeInTheDocument();
      expect(voiceCalls).toBe(1);

      // Next benign turn does not re-pause
      await user.type(screen.getByRole("textbox", { name: "Your words" }), "Neend theek thi aaj");
      await user.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText("Neend kaisi rahi?")).toBeInTheDocument();
      expect(screen.queryByText(/Yeh baat share karne ke liye shukriya/)).not.toBeInTheDocument();
    } finally {
      if (previousIdb) globalThis.indexedDB = previousIdb;
      else Reflect.deleteProperty(globalThis, "indexedDB");
    }
  });

  it("shows the sample notice when running on the seeded sample profile and keeps full-pass failures for retry", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await sampleStore();
    const api = apiFrom(async () => jsonResponse(200, { ai: false, voice: false }));
    const { control } = renderMind(store, api);
    expect(
      await screen.findByText("This is a made-up sample, so you can look around. It is not your record."),
    ).toBeInTheDocument();

    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "Rough day",
        fullPassStatus: "failed",
        hasRecordedAudio: true,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Unchecked preview. These words are not the final transcription.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send the recording again" })).toBeInTheDocument();
  });

  it("keeps unsent words visible after Stop at a crisis pause and hides them once saved as a plain note", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    const api = apiFrom(async (url) => {
      if (url === "/api/mind/turn") {
        return jsonResponse(200, {
          safety: { crisis: true },
          outcome: { done: false, question: "How long have you felt this way?" },
        });
      }
      return jsonResponse(200, { ai: true, voice: false });
    });

    renderMind(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "I want to die");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Zero sleep for three nights");
    await user.click(screen.getByRole("button", { name: "Stop for now" }));

    const wordsBox = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(wordsBox).toBeInTheDocument();
    expect(wordsBox.value).toContain("Zero sleep for three nights");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save as a plain note" }));
    await waitFor(async () => expect(await store.listMindCheckIns()).toHaveLength(1));
    const checkIns = await store.listMindCheckIns();
    expect(checkIns[0]?.whatHappened).toContain("Zero sleep for three nights");
    expect(screen.queryByRole("textbox", { name: "Your words" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
  });

  it("keeps words typed during a crisis pause visible when Continue saves a stashed finished check-in", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    const api = apiFrom(async (url) => {
      if (url === "/api/mind/turn") {
        return jsonResponse(200, {
          safety: { crisis: true },
          outcome: {
            done: true,
            checkIn: {
              summary: "Heavy night after poor sleep",
              mood: "overwhelmed",
              themes: ["sleep"],
            },
          },
        });
      }
      return jsonResponse(200, { ai: true, voice: false });
    });

    renderMind(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "I want to end my life");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Follow up about boundary with manager");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("heading", { name: "Heavy night after poor sleep" })).toBeInTheDocument();
    const wordsBox = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(wordsBox).toBeInTheDocument();
    expect(wordsBox.value).toBe("Follow up about boundary with manager");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
  });
});
