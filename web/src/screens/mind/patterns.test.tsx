import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen, sampleStore } from "../test-utils";
import { PatternsScreen } from "./patterns";

describe("patterns", () => {
  it("shows a kind empty state and too-little-data state without calling AI", async () => {
    const user = userEvent.setup();
    let aiCalls = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/mind/patterns") aiCalls += 1;
      return busyResponse();
    });

    const empty = await freshStore();
    const first = renderScreen(<PatternsScreen />, { store: empty, api, section: "mind", path: "/patterns" });
    expect(
      await screen.findByText("No check-ins yet. Once you have a couple of check-ins, you can ask for patterns here."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a check-in" })).toHaveAttribute("href", "/mind");
    expect(aiCalls).toBe(0);
    first.unmount();

    const one = await freshStore();
    await one.saveMindCheckIn({
      id: "chk-1",
      at: "2026-11-28T10:00:00.000Z",
      mood: "tired",
      themes: ["sleep"],
      summary: "Short night before demo.",
      createdAt: NOW,
      updatedAt: NOW,
    });
    renderScreen(<PatternsScreen />, { store: one, api, section: "mind", path: "/patterns" });
    expect(
      await screen.findByText("There is only one check-in so far. Add another check-in or two so there is enough to go on."),
    ).toBeInTheDocument();
    expect(screen.getByText("Short night before demo.")).toBeInTheDocument();
    expect(aiCalls).toBe(0);
    expect(user).toBeDefined();
  });

  it("shows timeline without AI, fetches observations when asked, links to check-ins, and handles AI busy", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.saveMindCheckIn({
      id: "chk-a",
      at: "2026-11-24T10:00:00.000Z",
      mood: "drained",
      sleep: "5 hrs",
      themes: ["work stress", "sleep"],
      summary: "Late release kept sleep at 5 hours.",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await store.saveMindCheckIn({
      id: "chk-b",
      at: "2026-11-28T10:00:00.000Z",
      mood: "calm",
      sleep: "7 hrs",
      themes: ["boundaries", "sleep"],
      summary: "Logged off at 8 pm and slept well.",
      createdAt: NOW,
      updatedAt: NOW,
    });

    let failPatterns = true;
    let patternCalls = 0;
    const api = apiFrom(async (url) => {
      if (url === "/api/mind/patterns") {
        patternCalls += 1;
        if (failPatterns) return busyResponse();
        return jsonResponse(200, {
          observations: [
            {
              text: "Earlier logoff evenings lined up with calmer mornings and 7 hours of sleep.",
              checkInIds: ["chk-b", "chk-a"],
            },
          ],
        });
      }
      return busyResponse();
    });

    renderScreen(<PatternsScreen />, { store, api, section: "mind", path: "/patterns" });
    expect(await screen.findByText("Late release kept sleep at 5 hours.")).toBeInTheDocument();
    expect(screen.getByText("Logged off at 8 pm and slept well.")).toBeInTheDocument();
    // AI is not called automatically on mount
    expect(patternCalls).toBe(0);

    // Ask for patterns when AI is busy -> timeline remains intact
    await user.click(screen.getByRole("button", { name: "Look for patterns" }));
    expect(await screen.findByText("AI is busy. Try again in a moment.")).toBeInTheDocument();
    expect(screen.getByText("Late release kept sleep at 5 hours.")).toBeInTheDocument();

    // Retry when AI responds -> shows linked observation
    failPatterns = false;
    await user.click(screen.getByRole("button", { name: "Look for patterns" }));
    expect(
      await screen.findByText("Earlier logoff evenings lined up with calmer mornings and 7 hours of sleep."),
    ).toBeInTheDocument();
    const linkButtons = screen.getAllByRole("button", { name: /Check-in:/ });
    expect(linkButtons).toHaveLength(2);
    await user.click(linkButtons[0]!);
    expect(await screen.findByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("edits and deletes check-ins on the timeline with crisis checking and shows sample notice", async () => {
    const user = userEvent.setup();
    const store = await sampleStore();
    const api = apiFrom(async () => busyResponse());
    renderScreen(<PatternsScreen />, { store, api, section: "mind", path: "/patterns" });

    expect(
      await screen.findByText("This is a made-up sample, so you can look around. It is not your record."),
    ).toBeInTheDocument();

    const firstEdit = screen.getAllByRole("button", { name: /^Edit check-in/ })[0]!;
    await user.click(firstEdit);
    const summaryBox = await screen.findByRole("textbox", { name: "Summary" });
    await user.clear(summaryBox);
    await user.type(summaryBox, "Updated calm evening note");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Updated calm evening note")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit check-in Updated calm evening note" }));
    const crisisBox = await screen.findByRole("textbox", { name: "What happened" });
    await user.type(crisisBox, " I want to die");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete check-in Updated calm evening note" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Updated calm evening note")).not.toBeInTheDocument());
  });
});
