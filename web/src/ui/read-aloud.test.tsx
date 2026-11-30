import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "@mentioned/core/store";
import type { ApiClient } from "../api/client";
import { ScreenServices } from "../screens/services";
import { READ_ALOUD_BUSY_TEXT, ReadAloudButton, type SpokenAudio } from "./read-aloud";

const WAV_BASE64 = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

function setup(options: { voice: boolean; voiceOk?: boolean }) {
  const status = vi.fn(async () => ({ ok: true as const, data: { ai: true, voice: options.voice } }));
  const voice = vi.fn(async () =>
    options.voiceOk === false
      ? { ok: false as const, error: { code: "ai_busy" as const, message: "AI is busy. Try again in a moment." } }
      : { ok: true as const, data: { mimeType: "audio/wav" as const, audioBase64: WAV_BASE64 } },
  );
  const api = { status, voice } as unknown as ApiClient;
  const audios: SpokenAudio[] = [];
  const audioFactory = () => {
    const audio: SpokenAudio = {
      src: "",
      onended: null,
      onerror: null,
      play: vi.fn(async () => undefined),
      pause: vi.fn(),
    };
    audios.push(audio);
    return audio;
  };
  const buildText = vi.fn(() => "hello there");
  function view(two = false) {
    return render(
      <ScreenServices store={createMemoryStore()} api={api}>
        <ReadAloudButton language="en" buildText={buildText} audioFactory={audioFactory} />
        {two ? <ReadAloudButton language="en" buildText={buildText} audioFactory={audioFactory} /> : null}
      </ScreenServices>,
    );
  }
  return { view, status, voice, audios, buildText };
}

describe("ReadAloudButton", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:fake");
    URL.revokeObjectURL = vi.fn();
  });

  it("plays the spoken text, shows Stop while speaking, and stops on request", async () => {
    const { view, audios, voice } = setup({ voice: true });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Read it to me" }));
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    expect(voice).toHaveBeenCalledWith({ language: "en", text: "hello there" });
    expect(audios[0]!.play).toHaveBeenCalled();
    await userEvent.click(stopButton);
    expect(audios[0]!.pause).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Read it to me" })).toBeInTheDocument();
    expect(screen.queryByText(READ_ALOUD_BUSY_TEXT)).toBeNull();
  });

  it("returns to the idle label when playback ends", async () => {
    const { view, audios } = setup({ voice: true });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Read it to me" }));
    await screen.findByRole("button", { name: "Stop" });
    audios[0]!.onended?.(null);
    await waitFor(() => expect(screen.getByRole("button", { name: "Read it to me" })).toBeInTheDocument());
  });

  it("shows the busy fallback when voice is off, without calling the voice route", async () => {
    const { view, voice } = setup({ voice: false });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Read it to me" }));
    expect(await screen.findByText(READ_ALOUD_BUSY_TEXT)).toBeInTheDocument();
    expect(voice).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Read it to me" })).toBeInTheDocument();
  });

  it("shows the busy fallback when the voice route fails", async () => {
    const { view } = setup({ voice: true, voiceOk: false });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Read it to me" }));
    expect(await screen.findByText(READ_ALOUD_BUSY_TEXT)).toBeInTheDocument();
  });

  it("plays one at a time", async () => {
    const { view, audios } = setup({ voice: true });
    view(true);
    const [first, second] = screen.getAllByRole("button", { name: "Read it to me" });
    await userEvent.click(first!);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Stop" })).toHaveLength(1));
    await userEvent.click(second!);
    await waitFor(() => expect(audios).toHaveLength(2));
    await waitFor(() => expect(audios[0]!.pause).toHaveBeenCalled());
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Stop" })).toHaveLength(1));
  });
});
