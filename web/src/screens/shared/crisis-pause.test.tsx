import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { encodeBase64, type TaskRequestOf } from "@mentioned/core/contract";
import { useEffect, useState } from "react";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import type { AudioControllerState } from "../../audio";
import { TellInterview, type TellMic } from "../body/tell";
import { resetTellSession } from "../body/tell-session";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen } from "../test-utils";

const WAV = encodeBase64(
  Uint8Array.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
  ]),
);

function idleMicState(): AudioControllerState {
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

function DummyMicProbe() {
  const [view] = useState(idleMicState);
  const mic: TellMic = {
    view,
    getSnapshot: () => view,
    start: async () => true,
    stop: async () => ({ outcome: "empty", transcript: "" }),
    retryFailed: async () => ({ outcome: "empty", transcript: "" }),
    discardRecording: async () => undefined,
  };
  useEffect(() => undefined, []);
  return <TellInterview mic={mic} />;
}

beforeEach(() => {
  resetTellSession();
});

describe("crisis pause in shared interview", () => {
  it("pauses on 'Mujhe ab jeene ka mann nahi karta', suppresses follow-up and voice, and supports continue with repeat signal", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.updateSettings({ language: "hinglish", voiceEnabled: true }, NOW);
    let voiceCalls = 0;
    let turnCount = 0;
    const api = apiFrom(async (url, init) => {
      if (url === "/api/status") return jsonResponse(200, { ai: true, voice: true });
      if (url === "/api/voice") {
        voiceCalls += 1;
        return jsonResponse(200, { mimeType: "audio/wav", audioBase64: WAV });
      }
      if (url === "/api/safety/screen") {
        const body = JSON.parse(String(init?.body)) as TaskRequestOf<"safetyScreen">;
        return jsonResponse(200, { crisis: /hopeless|give up/i.test(body.text) });
      }
      if (url === "/api/tell/turn") {
        turnCount += 1;
        if (turnCount === 1) {
          return jsonResponse(200, {
            safety: { crisis: true },
            outcome: { done: false, question: "Kab se aisa lag raha hai?" },
          });
        }
        if (turnCount === 2) {
          // Server sees earlier turn 1 in turns[], so safety.crisis is true,
          // but safetyScreen on the new turn alone returns false.
          return jsonResponse(200, {
            safety: { crisis: true },
            outcome: { done: false, question: "Aur kya hua?" },
          });
        }
        return jsonResponse(200, {
          safety: { crisis: true },
          outcome: { done: true, entry: { kind: "symptom", title: "Low mood" } },
        });
      }
      return busyResponse();
    });

    renderScreen(<DummyMicProbe />, { store, api });
    const box = await screen.findByRole("textbox", { name: "Your words" });
    await user.type(box, "Mujhe ab jeene ka mann nahi karta");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    expect(screen.getByText(/Yeh baat share karne ke liye shukriya/)).toBeInTheDocument();
    expect(screen.queryByText("Kab se aisa lag raha hai?")).not.toBeInTheDocument();
    expect(voiceCalls).toBe(0);
    expect(screen.queryByLabelText("Spoken question")).not.toBeInTheDocument();
    expect(await store.listEntries()).toHaveLength(0);

    // Continue -> resumes with the stashed question, card stays available, earlier words don't pause next benign turn
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Kab se aisa lag raha hai?")).toBeInTheDocument();
    await waitFor(() => expect(voiceCalls).toBe(1));
    expect(screen.getByRole("region", { name: "Help is available" })).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Your words" }), "Headache since morning");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Aur kya hua?")).toBeInTheDocument();
    expect(screen.queryByText(/Yeh baat share karne ke liye shukriya/)).not.toBeInTheDocument();

    // New crisis signal in a new answer pauses again and suppresses automatic save even when server returns done: true
    await user.type(screen.getByRole("textbox", { name: "Your words" }), "I want to end my life");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/Yeh baat share karne ke liye shukriya/)).toBeInTheDocument();
    expect(await store.listEntries()).toHaveLength(0);
  });

  it("shows warm Hindi text when AI is busy, preserves words across leave and return, and can save a plain note or stop", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.updateSettings({ language: "hi" }, NOW);
    const previousIdb = globalThis.indexedDB;
    globalThis.indexedDB = new IDBFactory();
    try {
      const api = apiFrom(async () => busyResponse());
      const first = renderScreen(<DummyMicProbe />, { store, api });
      await user.type(await screen.findByRole("textbox", { name: "Your words" }), "मैं जीना नहीं चाहता");
      await user.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/यह बात साझा करने के लिए धन्यवाद/)).toBeInTheDocument();
      expect(await screen.findByText(/AI is busy/)).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Help is available" })).toBeInTheDocument();

      // Dismissing CrisisCard keeps helpline reminder and a button to reopen the card
      await user.click(screen.getByRole("button", { name: "Dismiss" }));
      expect(screen.queryByRole("region", { name: "Help is available" })).not.toBeInTheDocument();
      expect(screen.getByText(/टेली-मानस: 14416/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Show helpline card" })).toBeInTheDocument();

      // Leave and return -> pause state and words remain, and helpline card is back in view
      first.unmount();
      renderScreen(<DummyMicProbe />, { store, api });
      expect(await screen.findByText(/यह बात साझा करने के लिए धन्यवाद/)).toBeInTheDocument();
      expect(screen.getByText("मैं जीना नहीं चाहता")).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Help is available" })).toBeInTheDocument();

      // Save as a plain note
      await user.click(screen.getByRole("button", { name: "Save as a plain note" }));
      await waitFor(async () => expect(await store.listEntries()).toHaveLength(1));

      // Start another mention and test Stop for now (saves nothing, keeps words, still lets them save as plain note)
      await user.click(screen.getByRole("button", { name: "Another mention" }));
      await store.updateSettings({ language: "en" }, NOW);
      await user.type(await screen.findByRole("textbox", { name: "Your words" }), "I feel like ending it all");
      await user.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/Thank you for sharing this/)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Stop for now" }));
      expect(screen.getByText("I feel like ending it all")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Another mention" })).toBeInTheDocument();
      expect(await store.listEntries()).toHaveLength(1);

      // Even after Stop for now (and across leave/return), Save as a plain note remains possible
      await user.click(screen.getByRole("button", { name: "Save as a plain note" }));
      await waitFor(async () => expect(await store.listEntries()).toHaveLength(2));
    } finally {
      if (previousIdb) globalThis.indexedDB = previousIdb;
      else Reflect.deleteProperty(globalThis, "indexedDB");
    }
  });
});
