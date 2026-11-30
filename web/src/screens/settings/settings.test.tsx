import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BodyEntry } from "@mentioned/core/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsScreen } from "./settings";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen, sampleStore } from "../test-utils";

const entry: BodyEntry = {
  id: "ent-export",
  at: NOW,
  kind: "other",
  title: "Export me",
  createdAt: NOW,
  updatedAt: NOW,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("settings", () => {
  it("downloads the records and leaves audio out", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.putEntry(entry);
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((value: Blob | MediaSource) => {
      blobs.push(value as Blob);
      return "blob:export";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    renderScreen(<SettingsScreen />, {
      store,
      api: apiFrom(async () => jsonResponse(200, { ai: true, voice: false })),
    });
    await user.click(await screen.findByRole("button", { name: "Export" }));
    expect(blobs).toHaveLength(1);
    const exported = JSON.parse(await blobs[0]!.text()) as {
      format: string;
      data: { entries: { title: string }[] };
      audio?: unknown;
    };
    expect(exported.format).toBe("mentioned.export");
    expect(exported.data.entries.some((item) => item.title === "Export me")).toBe(true);
    expect(exported.audio).toBeUndefined();
    expect(screen.getByText(/Stored audio is not included/)).toBeInTheDocument();
  });

  it("confirms destructive actions and keeps the privacy wording true", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.putEntry(entry);
    await store.updateSettings({ language: "hi" }, NOW);
    renderScreen(<SettingsScreen />, {
      store,
      api: apiFrom(async () => jsonResponse(200, { ai: true, voice: true })),
    });
    expect(await screen.findByText("AI is available.")).toBeInTheDocument();
    expect(screen.getByText("Voice is available.")).toBeInTheDocument();
    const fact = (term: string) => screen.getByText(term).nextElementSibling;
    expect(fact("Your records")).toHaveTextContent("Stay in this browser");
    expect(fact("Audio and text")).toHaveTextContent("Sent through our server to third-party AI models");
    expect(fact("Our server")).toHaveTextContent("Stores and logs no content");
    expect(fact("Research lookups")).toHaveTextContent("Send only search terms to PubMed and Europe PMC");
    expect(screen.getByText("Mentioned is for adults 18 and older.")).toBeInTheDocument();
    expect(screen.getByText("The doctor's judgement comes first.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete everything" }));
    expect(screen.getByText(/resets settings to the defaults/)).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(await store.getEntry("ent-export")).toBeDefined();
    expect((await store.getSettings()).language).toBe("hi");

    await user.click(screen.getByRole("button", { name: "Start fresh" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Start fresh" }));
    expect(await screen.findByText(/Your settings stayed/)).toBeInTheDocument();
    expect(await store.listEntries()).toHaveLength(0);
    expect((await store.getSettings()).language).toBe("hi");

    await user.click(screen.getByRole("button", { name: "Delete everything" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete everything" }));
    expect(await screen.findByText(/settings are back to the defaults/)).toBeInTheDocument();
    expect((await store.getSettings()).language).toBe("en");

    await user.click(screen.getByRole("button", { name: "Restore sample" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Restore sample" }));
    expect(await screen.findByText(/replaced with the made-up sample/)).toBeInTheDocument();
    expect((await store.listEntries()).length).toBeGreaterThan(0);
  });

  it("says when AI is busy and when voice is not available", async () => {
    const store = await freshStore();
    renderScreen(<SettingsScreen />, { store, api: apiFrom(async () => busyResponse()) });
    expect(await screen.findByText("AI is busy. Try again in a moment.")).toBeInTheDocument();
    expect(screen.getByText("Voice is not available. Questions stay as text.")).toBeInTheDocument();
  });

  it("can check AI status again", async () => {
    const user = userEvent.setup();
    const store = await sampleStore();
    let calls = 0;
    renderScreen(<SettingsScreen />, {
      store,
      api: apiFrom(async () => {
        calls += 1;
        return jsonResponse(200, { ai: false, voice: false });
      }),
    });
    expect(await screen.findByText("AI is not available right now.")).toBeInTheDocument();
    expect(screen.getByText(/made-up sample/i)).toBeInTheDocument();
    const seen = calls;
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(calls).toBeGreaterThan(seen);
  });
});
