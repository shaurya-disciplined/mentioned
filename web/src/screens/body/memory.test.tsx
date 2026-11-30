import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { resolveMedicine } from "@mentioned/core/meds";
import { createMedicineRecord, resolutionFromResolvedMedicine, type BodyEntry } from "@mentioned/core/store";
import { describe, expect, it } from "vitest";
import { MemoryScreen } from "./memory";
import { NOW, freshStore, renderScreen, sampleStore } from "../test-utils";

const DIZZY = "Subah uthte hi halka chakkar (brief lightheadedness)";

function entry(partial: Pick<BodyEntry, "id" | "title" | "kind"> & Partial<BodyEntry>): BodyEntry {
  return {
    at: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  };
}

describe("memory", () => {
  it("filters the timeline and keeps allergies and notes visible", async () => {
    const user = userEvent.setup();
    const store = await sampleStore();
    await store.putEntry(
      entry({ id: "note-1", kind: "other", title: "Plain parking note", notes: "Remember the ramp." }),
    );
    renderScreen(<MemoryScreen />, { store });
    expect(await screen.findByText(DIZZY)).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin")).toBeInTheDocument();
    expect(screen.getByText("Plain parking note")).toBeInTheDocument();
    expect(screen.getByText("Telma 40")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Symptoms" }));
    expect(screen.queryByText(DIZZY)).not.toBeInTheDocument();
    expect(screen.getByText("Plain parking note")).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Medicines" }));
    expect(screen.queryByText("Telma 40")).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Visits" }));
    expect(screen.queryByText("Physician follow-up — lab review & BP check")).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Reports" }));
    expect(screen.queryByText("Routine blood panel (Thyroid, Lipids, HbA1c, Vitamin D)")).not.toBeInTheDocument();
    expect(screen.getByText("Amoxicillin")).toBeInTheDocument();
  });

  it("says when no allergies are stored", async () => {
    const store = await freshStore();
    renderScreen(<MemoryScreen />, { store });
    expect(await screen.findByText("No allergies are stored.")).toBeInTheDocument();
    expect(screen.getByText("Nothing matches these filters.")).toBeInTheDocument();
  });

  it("opens the focused entry", async () => {
    const store = await sampleStore();
    renderScreen(<MemoryScreen />, { store, path: "/memory?focus=sample-ent-dizzy" });
    expect(await screen.findByText("twice this week right on standing up from bed")).toBeInTheDocument();
  });

  it("edits and deletes an entry after confirmation", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.putEntry(entry({ id: "ent-1", kind: "symptom", title: "Sore knee", notes: "After the stairs." }));
    renderScreen(<MemoryScreen />, { store });
    const edit = await screen.findByRole("button", { name: "Edit symptom Sore knee" });
    expect(edit.textContent?.trim()).toBe("Edit");
    const remove = screen.getByRole("button", { name: "Delete symptom Sore knee" });
    expect(remove.textContent?.trim()).toBe("Delete");
    await user.click(remove);
    expect(remove.closest("li")).toContainElement(screen.getByRole("dialog"));
    expect(screen.getByText("This removes this entry from this browser.")).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Sore knee")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit symptom Sore knee" }));
    expect(edit.closest("li")).toContainElement(screen.getByRole("textbox", { name: "Title" }));
    await user.clear(screen.getByRole("textbox", { name: "Title" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), "I want to die");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("region", { name: "Help is available" })).toBeInTheDocument();
    expect(await screen.findByText("I want to die")).toBeInTheDocument();
    expect((await store.getEntry("ent-1"))?.title).toBe("I want to die");

    await user.click(screen.getByRole("button", { name: "Delete symptom I want to die" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Removed.")).toBeInTheDocument();
    expect(await store.getEntry("ent-1")).toBeUndefined();
  });

  it("edits a medicine dose without asking the server and describes a visit delete", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.putMedicine(
      createMedicineRecord({ id: "med-1", phraseAsSaid: "Combiflam", doseAsSaid: "one", origin: "user", now: NOW }),
    );
    await store.putVisit({
      id: "vis-1",
      status: "planned",
      at: NOW,
      title: "Clinic follow-up",
      consentGiven: false,
      transcriptSegments: [],
      createdAt: NOW,
      updatedAt: NOW,
    });
    renderScreen(<MemoryScreen />, { store });
    await screen.findByRole("button", { name: "Edit medicine Combiflam" });
    await user.click(screen.getByRole("button", { name: "Edit medicine Combiflam" }));
    await user.clear(screen.getByRole("textbox", { name: "Dose" }));
    await user.type(screen.getByRole("textbox", { name: "Dose" }), "two tablets");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await store.getMedicine("med-1"))?.doseAsSaid).toBe("two tablets");

    await user.click(screen.getByRole("button", { name: "Delete visit Clinic follow-up" }));
    expect(screen.getByText("This removes the visit and the notes stored with it.")).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await store.getVisit("vis-1")).toBeUndefined();
  });

  it("asks for a match when a medicine name changes", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await store.putMedicine(
      createMedicineRecord({ id: "med-2", phraseAsSaid: "Combiflam", origin: "user", now: NOW }),
    );
    let normalise = 0;
    renderScreen(<MemoryScreen />, {
      store,
      api: {
        status: async () => ({ ok: true, data: { ai: false, voice: false } }),
        medicineNormalise: async () => {
          normalise += 1;
          return { ok: true, data: { candidates: [] } };
        },
      } as never,
    });
    await user.click(await screen.findByRole("button", { name: "Edit medicine Combiflam" }));
    await user.clear(screen.getByRole("textbox", { name: "Medicine name" }));
    await user.type(screen.getByRole("textbox", { name: "Medicine name" }), "Pan");
    await user.click(screen.getByRole("button", { name: "Check this medicine" }));
    expect(await screen.findByText(/matches more than one medicine/)).toBeInTheDocument();
    expect(normalise).toBe(0);
  });

  it("shows the resolved medicine name consistently with Medicines", async () => {
    const user = userEvent.setup({ delay: null });
    const store = await freshStore();
    await store.putMedicine(
      createMedicineRecord({
        id: "med-eco",
        phraseAsSaid: "Ecosprin",
        origin: "user",
        now: NOW,
        resolved: resolutionFromResolvedMedicine(resolveMedicine("Ecosprin 75")),
      }),
    );

    renderScreen(<MemoryScreen />, { store });
    expect(await screen.findByText("Ecosprin 75")).toBeInTheDocument();
    expect(screen.queryByText("Ecosprin")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View medicine Ecosprin 75" }));
    expect(await screen.findByRole("heading", { name: "Ecosprin 75" })).toBeInTheDocument();
  });
});
