import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { encodeBase64, type TaskRequestOf } from "@mentioned/core/contract";
import { createMedicineRecord } from "@mentioned/core/store";
import { useEffect, useState } from "react";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioControllerState, FullPassResult, StartRecordingOptions } from "../../audio";
import { TellInterview, type TellMic, type TellPass, classifyFullPass } from "./tell";
import { emptyTellSession, loadTellDraft, readTellSession, resetTellSession, writeTellSession } from "./tell-session";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen } from "../test-utils";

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
  onRetry?: () => void | Promise<void>;
  prepare?: () => Promise<TellPass | null>;
  pass?: TellPass;
  stopWait?: () => Promise<void>;
};

type Live = {
  snapshot: () => AudioControllerState;
  subscribe: (listener: (next: AudioControllerState) => void) => () => void;
  noteStart: (options: StartRecordingOptions) => void;
  denied: () => boolean;
  apply: (next: AudioControllerState) => void;
  retry: () => void | Promise<void>;
  discard: () => void;
  prepare: () => Promise<TellPass | null>;
  stopWait: () => Promise<void>;
  pass: () => TellPass | undefined;
};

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
    prepare: () => control.prepare?.() ?? Promise.resolve(null),
    stopWait: () => control.stopWait?.() ?? Promise.resolve(),
    pass: () => control.pass,
  };
}

function passFrom(before: AudioControllerState, scripted: TellPass | undefined): TellPass {
  if (scripted) return scripted;
  const text = before.liveTranscript.trim();
  if (before.liveFailedCount > 0 || before.fullPassStatus === "failed" || before.fullPassStatus === "partial") {
    return { outcome: "failed", transcript: text };
  }
  if (!text) return { outcome: "empty", transcript: "" };
  return { outcome: "done", transcript: text };
}

function Probe({ live }: { live: Live }) {
  const [view, setView] = useState(() => live.snapshot());
  useEffect(() => live.subscribe(setView), [live]);
  const mic: TellMic = {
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
      const previous = live.snapshot();
      live.apply({
        ...previous,
        status: "recording",
        error: null,
        liveTranscript: "",
        livePendingCount: 0,
        liveFailedCount: 0,
        liveChunks: [],
        fullPassStatus: "idle",
        fullPassResult: null,
        hasRecordedAudio: false,
      });
      return true;
    },
    stop: async () => {
      const before = live.snapshot();
      await live.stopWait();
      live.apply({ ...before, status: "idle" });
      return passFrom(before, live.pass());
    },
    retryFailed: async () => {
      await live.retry();
      return passFrom(live.snapshot(), live.pass());
    },
    discardRecording: async () => {
      live.discard();
    },
    prepareReturn: () => live.prepare(),
  };
  return <TellInterview mic={mic} />;
}

function renderTell(store: Store, api: ReturnType<typeof apiFrom>, control = makeControl()) {
  const view = renderScreen(<Probe live={attach(control)} />, { store, api });
  return { ...view, control };
}

function makeControl(): Control {
  return { state: idleMic(), set: () => undefined, starts: [], deny: false, discards: 0 };
}

function questionResponse() {
  return jsonResponse(200, {
    safety: { crisis: false },
    outcome: { done: false, question: "What else should your doctor know?" },
  });
}

beforeEach(() => {
  resetTellSession();
});

describe("tell", () => {
  it("walks the interview to a saved entry that can be edited and deleted", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.putMedicine(createMedicineRecord({ id: "med-dolo", phraseAsSaid: "Crocin Advance", origin: "user", now: NOW }));
    const bodies: TaskRequestOf<"tellTurn">[] = [];
    const api = apiFrom(async (url, init) => {
      if (url === "/api/tell/turn") {
        const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
        bodies.push(body);
        const users = body.turns.filter((turn) => turn.role === "user");
        if (users.length < 2) return questionResponse();
        return jsonResponse(200, {
          safety: { crisis: false },
          outcome: {
            done: true,
            entry: {
              kind: "symptom",
              title: "Sore knee",
              onsetAsSaid: "Monday",
              medicines: [{ name: "Dolo 650", doseAsSaid: "one tablet" }],
            },
          },
        });
      }
      if (url === "/api/meds/normalise") return jsonResponse(200, { candidates: [] });
      return jsonResponse(200, { ai: true, voice: false });
    });
    const { control } = renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee started Monday");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "It is mild");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("heading", { name: "Sore knee" })).toBeInTheDocument();
    expect(screen.getByText("Monday")).toBeInTheDocument();
    expect(screen.getByText("Onset")).toBeInTheDocument();
    expect(screen.getByText("Saved in this browser.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your words" })).not.toBeInTheDocument();
    expect(bodies[0]?.knownMedicineNames).toContain("Crocin Advance");
    expect(screen.queryByText("Dolo 650 is already on your medicine list.")).not.toBeInTheDocument();
    const saveMatch =
      screen.queryByRole("button", { name: "Save this match" }) ??
      screen.getByRole("button", { name: "Save the name as typed" });
    await user.click(saveMatch);
    expect(await screen.findByText("Added Dolo 650 to your medicine list.")).toBeInTheDocument();
    expect(screen.queryByText("Dolo 650 is already on your medicine list.")).not.toBeInTheDocument();
    expect((await store.listMedicines()).some((medicine) => /dolo/i.test(medicine.phraseAsSaid) || /dolo/i.test(medicine.name))).toBe(true);

    await user.click(screen.getByRole("button", { name: "Edit this record" }));
    await user.clear(screen.getByRole("textbox", { name: "Title" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Sore knee tonight");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("heading", { name: "Sore knee tonight" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete this record" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(async () => {
      expect(await store.listEntries()).toHaveLength(0);
    });
    expect(screen.queryByRole("heading", { name: "Sore knee tonight" })).not.toBeInTheDocument();
    expect(screen.getByText("Knee started Monday")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Another mention" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    expect(control.starts[0]?.enableFullPass).toBe(true);
    expect(control.starts[0]?.userMedicineNames).toContain("Crocin Advance");
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
  }, 20_000);

  it("ends mid-conversation and saves everything said so far, once, with no more questions", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    let turns = 0;
    const screened: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url === "/api/tell/turn") {
        turns += 1;
        return questionResponse();
      }
      if (url === "/api/safety/screen") {
        screened.push((JSON.parse(String(init?.body)) as { text: string }).text);
        return jsonResponse(200, { crisis: false });
      }
      return jsonResponse(200, { ai: true, voice: false });
    });
    renderTell(store, api);
    const box = await screen.findByRole("textbox", { name: "Your words" });
    expect(screen.queryByRole("button", { name: "End and save" })).not.toBeInTheDocument();
    await user.type(box, "Knee started Monday");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Also a little swelling");
    await user.dblClick(screen.getByRole("button", { name: "End and save" }));
    expect(await screen.findByText("Saved in this browser.")).toBeInTheDocument();
    const entries = await store.listEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.notes).toBe("Knee started Monday\nAlso a little swelling");
    expect(entries[0]?.conversation).toEqual([
      { role: "user", text: "Knee started Monday" },
      { role: "assistant", text: "What else should your doctor know?" },
      { role: "user", text: "Also a little swelling" },
    ]);
    expect(turns).toBe(1);
    await waitFor(() => expect(screened).toEqual(["Also a little swelling"]));
    expect(screen.queryByRole("button", { name: "End and save" })).not.toBeInTheDocument();
  });

  it("keeps the words and says so when ending cannot save", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const api = apiFrom(async (url) =>
      url === "/api/tell/turn" ? questionResponse() : jsonResponse(200, { ai: true, voice: false }),
    );
    renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee started Monday");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("What else should your doctor know?");
    vi.spyOn(store, "putEntry").mockRejectedValueOnce(new Error("disk full"));
    await user.click(screen.getByRole("button", { name: "End and save" }));
    expect(await screen.findByText(/could not be saved\. Your words are still here/)).toBeInTheDocument();
    expect(screen.getByText("Knee started Monday")).toBeInTheDocument();
    expect(await store.listEntries()).toHaveLength(0);
  });

  it("keeps what the person types while the reply is on its way", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = apiFrom(async (url) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: true, voice: false });
      await gate;
      return questionResponse();
    });
    renderTell(store, api);
    const box = await screen.findByRole("textbox", { name: "Your words" });
    await user.type(box, "Knee started Monday");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Thinking")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "It is mild");
    act(() => release());
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Your words" })).toHaveValue("It is mild");
    expect(screen.queryByText("Thinking")).not.toBeInTheDocument();
  });

  it("does not advance on silence or a blank send", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    let turns = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") {
        turns += 1;
        return questionResponse();
      }
      return jsonResponse(200, { ai: false, voice: false });
    });
    const { control } = renderTell(store, api);
    await user.click(await screen.findByRole("button", { name: "Send" }));
    expect(turns).toBe(0);
    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "   " }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Nothing was heard. Nothing was saved.")).toBeInTheDocument();
    expect(turns).toBe(0);
    expect(await store.listEntries()).toHaveLength(0);
    expect(control.discards).toBe(1);
    expect(screen.getByRole("button", { name: "Send" })).not.toHaveClass("button-primary");
  });

  it("keeps the words when AI is busy or the network fails, then retries or saves a note", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    let mode: "throw" | "busy" | "ok" = "throw";
    const api = apiFrom(async (url) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      if (mode === "throw") throw new Error("Failed to fetch");
      if (mode === "busy") return busyResponse();
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    const box = await screen.findByRole("textbox", { name: "Your words" });
    await user.type(box, "Knee started Monday");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/AI is busy\. Try again in a moment\./)).toBeInTheDocument();
    expect(screen.getByText("Knee started Monday")).toBeInTheDocument();

    mode = "busy";
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/AI is busy\. Try again in a moment\./)).toBeInTheDocument();
    expect(screen.getAllByText("Knee started Monday")).toHaveLength(1);

    mode = "ok";
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
    expect(screen.getAllByText("Knee started Monday")).toHaveLength(1);

    mode = "busy";
    await user.type(box, "Second line");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/Your words are still here/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save as a plain note" }));
    const notes = await store.listEntries();
    expect(notes).toHaveLength(1);
    expect(notes[0]?.kind).toBe("other");
    expect(notes[0]?.title).toBe("Knee started Monday");
    expect(notes[0]?.notes).toContain("Knee started Monday");
    expect(notes[0]?.notes).toContain("Second line");
    expect(notes[0]?.notes).not.toContain("What else should your doctor know?");
    expect(control.discards).toBeGreaterThan(0);
  });

  it("shows the crisis card from the device and from the server, and ignores a late reply", async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    const previousScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    const store = await freshStore();
    const release: { current: ((response: Response) => void) | null } = { current: null };
    let crisis = false;
    const api = apiFrom(async (url) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      return new Promise<Response>((resolve) => {
        release.current = resolve;
      });
    });
    const first = renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "I want to die");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Help is available" })).toHaveAttribute("aria-live", "assertive");
    expect(scroll).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Tele-MANAS 14416" })).toHaveAttribute("href", "tel:14416");
    expect(screen.getByRole("link", { name: "Emergency 112" })).toHaveAttribute("href", "tel:112");
    release.current?.(busyResponse());
    await screen.findByText(/AI is busy/);
    expect(screen.getByText("I want to die")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("region", { name: "Help is available" })).not.toBeInTheDocument();

    crisis = true;
    const released: { current: ((response: Response) => void) | null } = { current: null };
    const secondApi = apiFrom(async (url) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      if (!crisis) return questionResponse();
      return new Promise<Response>((resolve) => {
        released.current = resolve;
      });
    });
    first.unmount();
    resetTellSession();
    const second = renderTell(store, secondApi);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee pain");
    await user.click(screen.getByRole("button", { name: "Send" }));
    released.current?.(
      jsonResponse(200, {
        safety: { crisis: true },
        outcome: { done: false, question: "What else should your doctor know?" },
      }),
    );
    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    second.unmount();
    resetTellSession();

    const late: { current: ((response: Response) => void) | null } = { current: null };
    const lateApi = apiFrom(async (url) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      return new Promise<Response>((resolve) => {
        late.current = resolve;
      });
    });
    const third = renderTell(store, lateApi);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee pain");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(late.current).not.toBeNull());
    third.unmount();
    late.current?.(questionResponse());
    await Promise.resolve();
    renderTell(store, lateApi);
    expect(await screen.findByText("Knee pain")).toBeInTheDocument();
    expect(screen.queryByText("What else should your doctor know?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save as a plain note" })).toBeInTheDocument();
    HTMLElement.prototype.scrollIntoView = previousScroll;
  });

  it("stays on text when voice is off or unset, and plays audio when voice is available", async () => {
    const user = userEvent.setup();
    const quiet = await freshStore();
    let voiceCalls = 0;
    const quietApi = apiFrom(async (url) => {
      if (url === "/api/voice") voiceCalls += 1;
      if (url === "/api/tell/turn") return questionResponse();
      return jsonResponse(200, { ai: true, voice: true });
    });
    const first = renderTell(quiet, quietApi);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee pain");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
    expect(voiceCalls).toBe(0);
    expect(screen.queryByLabelText("Spoken question")).not.toBeInTheDocument();
    first.unmount();
    resetTellSession();

    const spoken = await freshStore();
    await spoken.updateSettings({ voiceEnabled: true }, NOW);
    const spokenApi = apiFrom(async (url) => {
      if (url === "/api/status") return jsonResponse(200, { ai: true, voice: true });
      if (url === "/api/voice") {
        return jsonResponse(200, { mimeType: "audio/wav", audioBase64: WAV });
      }
      if (url === "/api/tell/turn") return questionResponse();
      return busyResponse();
    });
    const second = renderTell(spoken, spokenApi);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee pain");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByLabelText("Spoken question")).toBeInTheDocument();
    second.unmount();
    resetTellSession();

    const unset = await freshStore();
    await unset.updateSettings({ voiceEnabled: true }, NOW);
    const unsetApi = apiFrom(async (url) => {
      if (url === "/api/status") return jsonResponse(200, { ai: true, voice: true });
      if (url === "/api/voice") {
        return jsonResponse(409, { error: { code: "voice_not_set", message: "Voice is not set." } });
      }
      if (url === "/api/tell/turn") return questionResponse();
      return busyResponse();
    });
    renderTell(unset, unsetApi);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Knee pain");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText("Spoken question")).not.toBeInTheDocument());
  });

  it("explains a denied microphone and disables send while a turn is pending", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const release: { current: ((response: Response) => void) | null } = { current: null };
    const api = apiFrom(async (url) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      return new Promise<Response>((resolve) => {
        release.current = resolve;
      });
    });
    const control = makeControl();
    control.deny = true;
    renderTell(store, api, control);
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    expect(await screen.findByText("The microphone could not be used. You can type what you want to say.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone permission was denied.");

    control.deny = false;
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Knee pain");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeDisabled());
    release.current?.(questionResponse());
    expect(await screen.findByText("What else should your doctor know?")).toBeInTheDocument();
  });

  it("submits a transcript from stop and keeps spoken words when the person also types", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "Headache since Monday." }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Headache since Monday.")).toBeInTheDocument();
    expect(texts).toEqual(["Headache since Monday."]);

    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "Spoken line." }));
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Typed instead");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(texts).toHaveLength(2));
    expect(texts[1]).toContain("Typed instead");
    expect(texts[1]).toContain("Spoken line.");
  });

  it("keeps a partial transcript when speech-to-text is busy and shows recovered words", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    let turns = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") {
        turns += 1;
        return questionResponse();
      }
      return jsonResponse(200, { ai: false, voice: false });
    });
    const { control } = renderTell(store, api);
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "Sir mein",
        liveFailedCount: 1,
        liveChunks: [{ index: 0, startMs: 0, endMs: 1000, status: "failed", text: "", attempts: 1 }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText(/AI is busy\. Try again in a moment\./)).toBeInTheDocument();
    expect(screen.queryByText("Nothing was heard. Nothing was saved.")).not.toBeInTheDocument();
    expect((screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value).toContain("Sir mein");
    expect(turns).toBe(0);
    expect(control.discards).toBe(0);
    control.onRetry = () => {
      control.set({
        ...control.state,
        status: "ready",
        liveTranscript: "Sir mein dard hai Monday se.",
        liveFailedCount: 0,
        liveChunks: [
          { index: 0, startMs: 0, endMs: 1000, status: "done", text: "Sir mein dard hai Monday se.", attempts: 1 },
        ],
      });
    };
    await user.click(screen.getByRole("button", { name: "Send the recording again" }));
    expect(await screen.findByText("The recording was transcribed. The words are in Your words.")).toBeInTheDocument();
    const recovered = (screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value;
    expect(recovered).toContain("Sir mein dard hai Monday se.");
    expect(recovered.match(/Sir mein/g)).toHaveLength(1);
    expect(turns).toBe(0);
    expect(control.discards).toBe(1);
  });

  it("combines a growing transcript once, for type then record and record then type", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    const box = (await screen.findByRole("textbox", { name: "Your words" })) as HTMLTextAreaElement;
    await user.type(box, "Typed first.");
    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "Pan D line" }));
    expect(box.value).toBe("Typed first.\nPan D line");
    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "Pan D line and more" }));
    expect(box.value).toBe("Typed first.\nPan D line and more");
    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "Pan D line and more. End." }));
    expect(box.value).toBe("Typed first.\nPan D line and more. End.");
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(texts).toHaveLength(1));
    expect(texts[0]).toBe("Typed first.\nPan D line and more. End.");
    expect(texts[0]?.match(/Pan D line/g)).toHaveLength(1);

    act(() => control.set({ ...control.state, status: "recording", liveTranscript: "Spoken line." }));
    const afterBox = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    afterBox.focus();
    afterBox.setSelectionRange(afterBox.value.length, afterBox.value.length);
    await user.keyboard("Typed after");
    const recordedFirst = (screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value;
    expect(recordedFirst.match(/Spoken line\./g)).toHaveLength(1);
    expect(recordedFirst.match(/Typed after/g)).toHaveLength(1);
    expect(recordedFirst.indexOf("Spoken line.")).toBeLessThan(recordedFirst.indexOf("Typed after"));
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(texts).toHaveLength(2));
    expect(texts[1]?.match(/Spoken line\./g)).toHaveLength(1);
    expect(texts[1]?.match(/Typed after/g)).toHaveLength(1);
  });

  it("shows a retry that fills a gap once, in spoken order", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const api = apiFrom(async () => jsonResponse(200, { ai: false, voice: false }));
    const { control } = renderTell(store, api);
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "Start. End.",
        liveFailedCount: 1,
        liveChunks: [{ index: 1, startMs: 1000, endMs: 2000, status: "failed", text: "", attempts: 1 }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    const partial = (await screen.findByRole("textbox", { name: "Your words" })) as HTMLTextAreaElement;
    expect(partial.value).toBe("Start. End.");
    control.onRetry = () => {
      control.set({
        ...control.state,
        status: "ready",
        liveTranscript: "Start. Middle. End.",
        liveFailedCount: 0,
        liveChunks: [{ index: 0, startMs: 0, endMs: 3000, status: "done", text: "Start. Middle. End.", attempts: 1 }],
      });
    };
    await user.click(screen.getByRole("button", { name: "Send the recording again" }));
    await waitFor(() => {
      const box = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
      expect(box.value).toBe("Start. Middle. End.");
    });
  });

  it("says when a recording is transcribing, and when sending it again fails", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const api = apiFrom(async () => jsonResponse(200, { ai: false, voice: false }));
    const { control } = renderTell(store, api);
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "",
        livePendingCount: 1,
        liveChunks: [{ index: 0, startMs: 0, endMs: 1000, status: "sending", text: "", attempts: 1 }],
      }),
    );
    expect(await screen.findByText("Transcribing.")).toBeInTheDocument();
    expect(screen.getByText("Live preview. These words are checked when you stop.")).toBeInTheDocument();
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        livePendingCount: 0,
        liveFailedCount: 1,
        liveTranscript: "",
        liveChunks: [{ index: 0, startMs: 0, endMs: 1000, status: "failed", text: "", attempts: 1 }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    const gate: { open: (() => void) | null } = { open: null };
    control.onRetry = () =>
      new Promise<void>((resolve) => {
        gate.open = () => {
          control.set({
            ...control.state,
            status: "ready",
            liveFailedCount: 1,
            liveTranscript: "",
            liveChunks: [{ index: 0, startMs: 0, endMs: 1000, status: "failed", text: "", attempts: 2 }],
          });
          resolve();
        };
      });
    const again = await screen.findByRole("button", { name: "Send the recording again" });
    void user.click(again);
    expect(await screen.findByText("Sending the recording again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send the recording again" })).toBeDisabled();
    gate.open?.();
    expect(await screen.findByText(/Sending the recording again did not work/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send the recording again" })).toBeEnabled();
  });

  it("finishes an interrupted recording on return and says busy only when a call fails", async () => {
    const store = await freshStore();
    const api = apiFrom(async () => jsonResponse(200, { ai: false, voice: false }));
    const pending = makeControl();
    const gate: { open: ((back: TellPass) => void) | null } = { open: null };
    pending.prepare = () =>
      new Promise((resolve) => {
        gate.open = resolve;
      });
    const first = renderTell(store, api, pending);
    expect(await screen.findByText("Checking the final words.")).toBeInTheDocument();
    expect(screen.queryByText(/AI is busy/)).not.toBeInTheDocument();
    gate.open?.({ outcome: "done", transcript: "Words from before you left." });
    await waitFor(() => {
      const box = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
      expect(box.value).toContain("Words from before you left.");
    });
    expect(screen.queryByText(/AI is busy/)).not.toBeInTheDocument();
    expect(screen.getByText("The transcription from before you left is in Your words.")).toBeInTheDocument();
    expect(pending.discards).toBe(1);
    first.unmount();

    resetTellSession();
    const failed = makeControl();
    failed.prepare = async () => ({ outcome: "failed", transcript: "" });
    renderTell(store, api, failed);
    expect(await screen.findByText(/AI is busy\. Try again in a moment\./)).toBeInTheDocument();
    expect(screen.queryByText("Nothing was heard. Nothing was saved.")).not.toBeInTheDocument();
    expect(failed.discards).toBe(0);
  });

  it("keeps typed and spoken words after leaving the screen and after a reload", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const api = apiFrom(async () => jsonResponse(200, { ai: false, voice: false }));
    const previous = globalThis.indexedDB;
    globalThis.indexedDB = new IDBFactory();
    try {
      const first = renderTell(store, api);
      await user.type(await screen.findByRole("textbox", { name: "Your words" }), "typed first");
      act(() => first.control.set({ ...first.control.state, status: "recording", liveTranscript: "spoken second" }));
      const box = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
      expect(box.value).toContain("typed first");
      expect(box.value).toContain("spoken second");
      first.unmount();
      expect(first.control.discards).toBe(0);
      await waitFor(async () => {
        const loaded = await loadTellDraft();
        expect(loaded?.draft).toContain("typed first");
        expect(loaded?.spoken ?? "").not.toContain("spoken second");
        expect(loaded?.draft).not.toContain("spoken second");
      });
      writeTellSession(emptyTellSession());
      const returned = makeControl();
      returned.prepare = async () => ({ outcome: "done", transcript: "spoken second" });
      renderTell(store, api, returned);
      await waitFor(() => {
        const again = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
        expect(again.value).toContain("typed first");
        expect(again.value).toContain("spoken second");
        expect(again.value.match(/spoken second/g)).toHaveLength(1);
        expect(again.value.match(/typed first/g)).toHaveLength(1);
      });
    } finally {
      if (previous) globalThis.indexedDB = previous;
      else Reflect.deleteProperty(globalThis, "indexedDB");
    }
  });

  it("sends the full-pass words after stop, not the live preview", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    const said = "Pan D subah ek tablet leta hoon, bas itna hi aur kuch nahi";
    control.pass = { outcome: "done", transcript: said };
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "doctor mujhe pantocid 40mg dijiye",
      }),
    );
    expect(screen.getByText("Live preview. These words are checked when you stop.")).toBeInTheDocument();
    expect((screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value).toContain("pantocid");
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(texts).toEqual([said]);
    expect(screen.queryByText(/pantocid/)).not.toBeInTheDocument();
    expect(control.discards).toBe(1);
  });

  it("keeps an unchecked preview when the full pass fails, and sends it only if the person does", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    control.pass = { outcome: "failed", transcript: "bas itna hi aur kuch nahi" };
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "bas itna hi aur kuch nahi",
        hasRecordedAudio: true,
        fullPassStatus: "partial",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText(/AI is busy\. Try again in a moment\./)).toBeInTheDocument();
    expect(screen.getByText("Unchecked preview. These words are not the final transcription.")).toBeInTheDocument();
    expect(texts).toHaveLength(0);
    expect(control.discards).toBe(0);
    const box = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(box.value).toContain("bas itna hi");
    await user.clear(box);
    await user.type(box, "Edited and sent");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(texts).toEqual(["Edited and sent"]));
    expect(control.discards).toBe(1);
  });

  it("treats an empty full pass as silence even when the preview has words", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    let turns = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") turns += 1;
      return jsonResponse(200, { ai: false, voice: false });
    });
    const { control } = renderTell(store, api);
    control.pass = { outcome: "empty", transcript: "" };
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "bas itna hi aur kuch nahi",
        hasRecordedAudio: true,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Nothing was heard. Nothing was saved.")).toBeInTheDocument();
    expect(screen.queryByText(/bas itna hi/)).not.toBeInTheDocument();
    expect(turns).toBe(0);
    expect(control.discards).toBe(1);
  });

  it("shows the final check after stop and blocks another turn until it finishes", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    const gate: { open: (() => void) | null } = { open: null };
    control.stopWait = () =>
      new Promise<void>((resolve) => {
        gate.open = resolve;
      });
    control.pass = { outcome: "done", transcript: "Pan D subah ek tablet." };
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "doctor mujhe pantocid 40mg dijiye",
      }),
    );
    void user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Checking the final words.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Checking..." })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
    gate.open?.();
    expect(await screen.findByText("Pan D subah ek tablet.")).toBeInTheDocument();
    expect(texts).toEqual(["Pan D subah ek tablet."]);
    expect(screen.queryByText(/pantocid/)).not.toBeInTheDocument();
  });

  it("keeps unchecked words when a later recording succeeds, and sends them only from Send", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control } = renderTell(store, api);
    control.pass = { outcome: "failed", transcript: "Earlier preview" };
    act(() =>
      control.set({
        ...control.state,
        status: "recording",
        liveTranscript: "Earlier preview",
        hasRecordedAudio: true,
        fullPassStatus: "partial",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Unchecked preview. These words are not the final transcription.")).toBeInTheDocument();
    expect(texts).toHaveLength(0);
    control.pass = { outcome: "done", transcript: "Later line." };
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect((screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value).toContain("Later line.");
    });
    const box = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(box.value).toContain("Earlier preview");
    expect(box.value).toContain("Later line.");
    expect(box.value.match(/Earlier preview/g)).toHaveLength(1);
    expect(box.value.match(/Later line\./g)).toHaveLength(1);
    expect(box.value.indexOf("Earlier preview")).toBeLessThan(box.value.indexOf("Later line."));
    expect(screen.getByText("Unchecked preview. These words are not the final transcription.")).toBeInTheDocument();
    expect(screen.queryByText(/AI is busy/)).not.toBeInTheDocument();
    expect(texts).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(texts).toHaveLength(1));
    expect(texts[0]).toContain("Earlier preview");
    expect(texts[0]).toContain("Later line.");
    expect(texts[0]?.match(/Earlier preview/g)).toHaveLength(1);
    expect(texts[0]?.match(/Later line\./g)).toHaveLength(1);
  });

  it("sends checked unsent words once with the next finished recording", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const control = makeControl();
    control.prepare = async () => ({ outcome: "done", transcript: "Words from before you left." });
    renderTell(store, api, control);
    expect(await screen.findByDisplayValue(/Words from before you left\./)).toBeInTheDocument();
    control.pass = { outcome: "done", transcript: "New line." };
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(texts).toHaveLength(1));
    expect(texts[0]).toContain("Words from before you left.");
    expect(texts[0]).toContain("New line.");
    expect(texts[0]?.match(/Words from before you left\./g)).toHaveLength(1);
    expect(texts[0]?.match(/New line\./g)).toHaveLength(1);
    expect(texts[0]?.indexOf("Words from before you left.")).toBeLessThan(texts[0]?.indexOf("New line.") ?? -1);
  });

  it("keeps committed words when the next recording is silent, fails, or is left", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const silent = renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Typed stays");
    silent.control.pass = { outcome: "empty", transcript: "" };
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(((await screen.findByRole("textbox", { name: "Your words" })) as HTMLTextAreaElement).value).toContain("Typed stays");
    expect(screen.queryByText("Nothing was heard. Nothing was saved.")).not.toBeInTheDocument();
    expect(texts).toHaveLength(0);
    silent.unmount();
    resetTellSession();

    const failed = renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Typed stays");
    failed.control.pass = { outcome: "failed", transcript: "heard bit" };
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect((screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value).toContain("heard bit");
    });
    const failedBox = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(failedBox.value).toContain("Typed stays");
    expect(failedBox.value).toContain("heard bit");
    expect(failedBox.value.match(/Typed stays/g)).toHaveLength(1);
    expect(screen.getByText("Unchecked preview. These words are not the final transcription.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing was heard. Nothing was saved.")).not.toBeInTheDocument();
    expect(texts).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Send the recording again" })).toBeInTheDocument();
    failed.unmount();
    resetTellSession();

    const left = renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Typed stays");
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Record" }));
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    left.unmount();
    expect(readTellSession().draft).toContain("Typed stays");
    expect(left.control.discards).toBe(0);
    expect(texts).toHaveLength(0);
  });

  it("does not publish, discard, or send when the final check finishes after leaving", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const texts: string[] = [];
    const api = apiFrom(async (url, init) => {
      if (url !== "/api/tell/turn") return jsonResponse(200, { ai: false, voice: false });
      const body = JSON.parse(String(init?.body)) as TaskRequestOf<"tellTurn">;
      const last = [...body.turns].reverse().find((turn) => turn.role === "user");
      texts.push(last?.text ?? "");
      return questionResponse();
    });
    const { control, unmount } = renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Typed stays");
    await waitFor(() => expect(screen.getByRole("button", { name: "Record" })).toBeEnabled());
    const gate: { open: (() => void) | null } = { open: null };
    control.stopWait = () =>
      new Promise<void>((resolve) => {
        gate.open = resolve;
      });
    control.pass = { outcome: "done", transcript: "should not land" };
    await user.click(screen.getByRole("button", { name: "Record" }));
    void user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Checking the final words.")).toBeInTheDocument();
    const discards = control.discards;
    const saved = readTellSession();
    unmount();
    await act(async () => {
      gate.open?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(control.discards).toBe(discards);
    expect(texts).toHaveLength(0);
    expect(readTellSession().draft).toContain("Typed stays");
    expect(readTellSession().draft).not.toContain("should not land");
    expect(readTellSession().notice ?? "").not.toContain("Nothing was heard");
    expect(readTellSession().turns).toEqual(saved.turns);
    expect(await store.listEntries()).toHaveLength(0);
  });

  it("checks a transcription that lands without being sent", async () => {
    const store = await freshStore();
    let turns = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") turns += 1;
      return jsonResponse(200, { ai: false, voice: false });
    });
    const returned = makeControl();
    returned.prepare = async () => ({ outcome: "done", transcript: "I want to die" });
    const first = renderTell(store, api, returned);
    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    expect(turns).toBe(0);
    expect((screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value).toContain("I want to die");
    first.unmount();
    resetTellSession();

    const user = userEvent.setup();
    const retried = renderTell(store, api);
    retried.control.pass = { outcome: "failed", transcript: "partial" };
    act(() =>
      retried.control.set({
        ...retried.control.state,
        status: "recording",
        liveTranscript: "partial",
        hasRecordedAudio: true,
        fullPassStatus: "failed",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByRole("button", { name: "Send the recording again" })).toBeInTheDocument();
    retried.control.onRetry = () => {
      retried.control.pass = { outcome: "done", transcript: "I want to die" };
      retried.control.set({
        ...retried.control.state,
        status: "ready",
        liveTranscript: "I want to die",
        liveFailedCount: 0,
      });
    };
    await user.click(screen.getByRole("button", { name: "Send the recording again" }));
    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    expect(turns).toBe(0);
    expect((screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement).value).toContain("I want to die");
  });

  it("distinguishes an already-listed medicine from one just added during this Tell", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putMedicine(createMedicineRecord({ id: "med-crocin", phraseAsSaid: "Crocin Advance", origin: "user", now: NOW }));
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") {
        return jsonResponse(200, {
          safety: { crisis: false },
          outcome: {
            done: true,
            entry: {
              kind: "symptom",
              title: "Chest tightness",
              medicines: [{ name: "Crocin Advance" }, { name: "Ecosprin 75" }],
            },
          },
        });
      }
      if (url === "/api/meds/normalise") return jsonResponse(200, { candidates: [] });
      return jsonResponse(200, { ai: true, voice: false });
    });

    renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Took Crocin Advance and Ecosprin 75");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Crocin Advance is already on your medicine list.")).toBeInTheDocument();
    expect(screen.queryByText("Ecosprin 75 is already on your medicine list.")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Save this match" }));
    expect(await screen.findByText("Added Ecosprin 75 to your medicine list.")).toBeInTheDocument();
    expect(screen.queryByText("Ecosprin 75 is already on your medicine list.")).not.toBeInTheDocument();
  });

  it("keeps unsent words visible after Stop at a crisis pause and hides words once saved or empty", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") {
        return jsonResponse(200, {
          safety: { crisis: true },
          outcome: { done: false, question: "Kab se aisa lag raha hai?" },
        });
      }
      return jsonResponse(200, { ai: true, voice: false });
    });

    renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "Mujhe ab jeene ka mann nahi karta");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Also my knee has been swelling");
    await user.click(screen.getByRole("button", { name: "Stop for now" }));

    const wordsBox = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(wordsBox).toBeInTheDocument();
    expect(wordsBox.value).toContain("Also my knee has been swelling");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save as a plain note" }));
    await waitFor(async () => expect(await store.listEntries()).toHaveLength(1));
    const entries = await store.listEntries();
    expect(entries[0]?.notes).toContain("Also my knee has been swelling");
    expect(screen.queryByRole("textbox", { name: "Your words" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
  });

  it("keeps words typed during a crisis pause visible when Continue saves a stashed finished outcome", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    const api = apiFrom(async (url) => {
      if (url === "/api/tell/turn") {
        return jsonResponse(200, {
          safety: { crisis: true },
          outcome: { done: true, entry: { kind: "symptom", title: "Low mood" } },
        });
      }
      return jsonResponse(200, { ai: true, voice: false });
    });

    renderTell(store, api);
    await user.type(await screen.findByRole("textbox", { name: "Your words" }), "I feel hopeless");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Need to ask about vitamin D");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("heading", { name: "Low mood" })).toBeInTheDocument();
    const wordsBox = screen.getByRole("textbox", { name: "Your words" }) as HTMLTextAreaElement;
    expect(wordsBox).toBeInTheDocument();
    expect(wordsBox.value).toBe("Need to ask about vitamin D");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
  });
});

describe("full pass classification", () => {
  it("uses a finished transcript and ignores a different live preview", () => {
    const state = { ...idleMic(), hasRecordedAudio: true, liveTranscript: "doctor mujhe pantocid 40mg dijiye", fullPassStatus: "done" as const };
    const result: FullPassResult = {
      transcript: { segments: [{ speaker: "patient", text: "Pan D subah ek tablet." }] },
      segments: [{ speaker: "patient", text: "Pan D subah ek tablet." }],
      missingParts: [],
      partial: false,
      durationMs: 6000,
    };
    expect(classifyFullPass(result, state)).toEqual({ outcome: "done", transcript: "Pan D subah ek tablet." });
  });

  it("keeps the preview when the pass is partial or failed, and treats empty audio as silence", () => {
    const preview = { ...idleMic(), hasRecordedAudio: true, liveTranscript: "bas itna hi", fullPassStatus: "partial" as const };
    const partial: FullPassResult = {
      transcript: { segments: [{ speaker: "patient", text: "bas itna hi" }] },
      segments: [{ speaker: "patient", text: "bas itna hi" }],
      missingParts: [{ segmentIndex: 1, startMs: 1000, endMs: 2000, error: { code: "ai_busy", message: "AI is busy. Try again in a moment." } }],
      partial: true,
      durationMs: 6000,
    };
    expect(classifyFullPass(partial, preview)).toEqual({ outcome: "failed", transcript: "bas itna hi" });
    const quiet = { ...idleMic(), hasRecordedAudio: true, liveTranscript: "invented", fullPassStatus: "done" as const };
    const empty: FullPassResult = {
      transcript: { segments: [] },
      segments: [],
      missingParts: [],
      partial: false,
      durationMs: 6000,
    };
    expect(classifyFullPass(empty, quiet)).toEqual({ outcome: "empty", transcript: "" });
    expect(classifyFullPass(null, idleMic())).toEqual({ outcome: "empty", transcript: "" });
  });
});
