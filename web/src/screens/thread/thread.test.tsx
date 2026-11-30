import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { freshStore, NOW, renderScreen, sampleStore } from "../test-utils";
import { ThreadScreen } from "./thread";

const conversation = [
  { role: "user" as const, text: "Sir mein dard hai" },
  { role: "assistant" as const, text: "Kab se?" },
  { role: "user" as const, text: "Monday se" },
];

describe("thread", () => {
  it("shows the messages of a body record exactly as they were", async () => {
    const store = await freshStore();
    await store.putEntry({
      id: "ent-t1",
      at: NOW,
      kind: "symptom",
      title: "Headache since Monday",
      conversation,
      createdAt: NOW,
      updatedAt: NOW,
    });
    renderScreen(<ThreadScreen />, { store, path: "/thread?kind=body&id=ent-t1" });
    for (const turn of conversation) expect(await screen.findByText(turn.text)).toBeInTheDocument();
    expect(screen.queryByText(/messages were not kept/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit or delete" })).toHaveAttribute("href", "/memory?focus=ent-t1");
  });

  it("shows the messages of a mind check-in", async () => {
    const store = await freshStore();
    await store.saveMindCheckIn({
      id: "chk-t1",
      at: NOW,
      themes: [],
      summary: "A slow week",
      conversation,
      createdAt: NOW,
      updatedAt: NOW,
    });
    renderScreen(<ThreadScreen />, { store, path: "/thread?kind=mind&id=chk-t1" });
    expect(await screen.findByText("Monday se")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit or delete" })).toHaveAttribute("href", "/patterns?focus=chk-t1");
  });

  it("never passes a saved title off as something the person typed", async () => {
    const store = await sampleStore();
    renderScreen(<ThreadScreen />, { store, path: "/thread?kind=body&id=sample-ent-dizzy" });
    expect(await screen.findByText(/messages were not kept/)).toBeInTheDocument();
    expect(screen.queryByText("You")).not.toBeInTheDocument();
  });

  it("says so when the record is gone", async () => {
    const store = await freshStore();
    renderScreen(<ThreadScreen />, { store, path: "/thread?kind=body&id=nope" });
    expect(await screen.findByText("This thread isn't here any more.")).toBeInTheDocument();
  });
});
