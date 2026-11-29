import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { resolveMedicine } from "@mentioned/core/meds";
import { createMedicineRecord, resolutionFromResolvedMedicine } from "@mentioned/core/store";
import { describe, expect, it } from "vitest";
import { MedicinesScreen } from "./medicines";
import { NOW, apiFrom, busyResponse, freshStore, jsonResponse, renderScreen, sampleStore } from "../test-utils";

async function putPhrase(store: Awaited<ReturnType<typeof freshStore>>, id: string, phrase: string, stoppedAt?: string) {
  await store.putMedicine(
    createMedicineRecord({
      id,
      phraseAsSaid: phrase,
      origin: "user",
      now: NOW,
      ...(stoppedAt ? { stoppedAt } : {}),
    }),
  );
}

describe("medicines", () => {
  it("shows a listed clash and credits the data", async () => {
    const store = await freshStore();
    await putPhrase(store, "med-asp", "Aspirin");
    await putPhrase(store, "med-ibu", "Ibuprofen");
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByRole("heading", { name: "Listed clash" })).toBeInTheDocument();
    expect(screen.getByText(/Severity: Major/)).toBeInTheDocument();
    expect(screen.getAllByText(/Ask your doctor/).length).toBeGreaterThan(0);
    const links = screen.getAllByRole("link", { name: "DDInter 2.0" });
    expect(links[0]).toHaveAttribute("rel", "noreferrer");
    expect(screen.getByRole("link", { name: "CC BY-NC-SA 4.0" })).toHaveAttribute("rel", "noreferrer");
    expect(document.body.textContent?.toLowerCase().includes("safe")).toBe(false);
  });

  it("shows a pair that was checked with none listed", async () => {
    const store = await freshStore();
    await putPhrase(store, "med-panto", "Pantoprazole");
    await putPhrase(store, "med-levo", "Levocetirizine");
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/No interaction between/)).toBeInTheDocument();
    expect(screen.getByText(/Other results \(/)).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase().includes("safe")).toBe(false);
  });

  it("shows a pair the data does not cover", async () => {
    const store = await freshStore();
    await putPhrase(store, "med-telma", "Telma 40");
    await putPhrase(store, "med-amlong", "Amlong 5");
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/not covered in our current dataset/)).toBeInTheDocument();
    expect(screen.getByText(/Other results \(/)).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase().includes("safe")).toBe(false);
  });

  it("does not present an unchecked or one-medicine list as a result", async () => {
    const store = await freshStore();
    await store.updateSettings({ clashCheckEnabled: false }, NOW);
    await putPhrase(store, "med-asp", "Aspirin");
    await putPhrase(store, "med-ibu", "Ibuprofen");
    const off = renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/Clash check is off/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Listed clash" })).not.toBeInTheDocument();
    off.unmount();

    await store.updateSettings({ clashCheckEnabled: true }, NOW);
    await store.deleteMedicine("med-ibu");
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/Add at least two current medicines/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Listed clash" })).not.toBeInTheDocument();
  });

  it("keeps a stopped medicine out of the clash check", async () => {
    const store = await freshStore();
    await putPhrase(store, "med-asp", "Aspirin");
    await putPhrase(store, "med-ibu", "Ibuprofen", NOW);
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/Add at least two current medicines/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stopped" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Listed clash" })).not.toBeInTheDocument();
  });

  it("confirms a local brand without the server and can save an unknown name", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const paths: string[] = [];
    const api = apiFrom(async (url) => {
      paths.push(url);
      if (url === "/api/meds/normalise") {
        return jsonResponse(200, {
          candidates: [{ generics: ["example"], confidence: 0.2, source: "ai" }],
        });
      }
      return busyResponse();
    });
    renderScreen(<MedicinesScreen />, { store, api });
    const name = await screen.findByRole("textbox", { name: "Medicine name" });
    await user.type(name, "Combiflam");
    await user.click(screen.getByRole("button", { name: "Check this medicine" }));
    await user.click(await screen.findByRole("button", { name: "Save this match" }));
    expect(await screen.findByText(/ibuprofen/i)).toBeInTheDocument();
    expect(paths.filter((path) => path === "/api/meds/normalise")).toHaveLength(0);
    const saved = await store.listMedicines();
    expect(saved.some((medicine) => medicine.phraseAsSaid === "Combiflam")).toBe(true);

    await user.type(screen.getByRole("textbox", { name: "Medicine name" }), "Moonleaf tonic");
    await user.click(screen.getByRole("button", { name: "Check this medicine" }));
    expect(await screen.findByText(/example/)).toBeInTheDocument();
    expect(paths.filter((path) => path === "/api/meds/normalise")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Save the name as typed" }));
    expect(await screen.findByText("Saved as typed. No generic match is stored for this name.")).toBeInTheDocument();
    expect((await store.listMedicines()).some((medicine) => medicine.phraseAsSaid === "Moonleaf tonic")).toBe(true);
  });

  it("lets a person save the typed name when matching is busy", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    const api = apiFrom(async (url) => (url === "/api/meds/normalise" ? busyResponse() : busyResponse()));
    renderScreen(<MedicinesScreen />, { store, api });
    await user.type(await screen.findByRole("textbox", { name: "Medicine name" }), "Moonleaf tonic");
    await user.click(screen.getByRole("button", { name: "Check this medicine" }));
    expect(await screen.findByText(/AI is busy/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save the name as typed" }));
    expect((await store.listMedicines()).some((medicine) => medicine.phraseAsSaid === "Moonleaf tonic")).toBe(true);
  });

  it("edits, focuses, and deletes a medicine", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    await putPhrase(store, "med-asp", "Aspirin");
    const paths: string[] = [];
    const api = apiFrom(async (url) => {
      paths.push(url);
      return busyResponse();
    });
    const first = renderScreen(<MedicinesScreen />, { store, api, path: "/medicines?focus=med-asp" });
    const name = await screen.findByRole("textbox", { name: "Medicine name" });
    expect(name).toHaveValue("Aspirin");
    await user.type(screen.getByRole("textbox", { name: "Dose" }), "one tablet");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await store.getMedicine("med-asp"))?.doseAsSaid).toBe("one tablet");
    expect(paths.filter((path) => path === "/api/meds/normalise")).toHaveLength(0);
    first.unmount();

    renderScreen(<MedicinesScreen />, { store, api });
    const remove = await screen.findByRole("button", { name: "Delete Aspirin" });
    expect(remove.textContent?.trim()).toBe("Delete");
    await user.click(remove);
    expect(remove.closest("li")).toContainElement(screen.getByRole("dialog"));
    expect(screen.getByText("This removes this medicine from this browser.")).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(await store.getMedicine("med-asp")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Delete Aspirin" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Removed.")).toBeInTheDocument();
    expect(await store.getMedicine("med-asp")).toBeUndefined();
  });

  it("names a medicine the data cannot check", async () => {
    const store = await freshStore();
    await putPhrase(store, "med-asp", "Aspirin");
    await putPhrase(store, "med-z", "Zyqorvax 10");
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText("Could not check Zyqorvax 10. The data does not cover this medicine.")).toBeInTheDocument();
    const before = document.body.textContent?.split("Add a medicine")[0] ?? "";
    expect(before).toContain("Zyqorvax");
    expect(before.toLowerCase().includes("safe")).toBe(false);
  });

  it("checks the confirmed identity of a misspelled name", async () => {
    const store = await freshStore();
    await store.putMedicine(
      createMedicineRecord({
        id: "med-asprin",
        phraseAsSaid: "Asprin",
        origin: "user",
        now: NOW,
        resolved: resolutionFromResolvedMedicine(resolveMedicine("Aspirin")),
      }),
    );
    await putPhrase(store, "med-ibu", "Ibuprofen");
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/Severity: Major/)).toBeInTheDocument();
    expect(screen.getByText(/Asprin and Ibuprofen|Ibuprofen and Asprin/)).toBeInTheDocument();
  });

  it("keeps lesser clash results compact so the medicine list stays reachable", async () => {
    const store = await sampleStore();
    renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByRole("heading", { name: "Current medicines" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check this medicine" })).toBeInTheDocument();
    const details = screen.getByText(/Other results \(\d+\)/).closest("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    for (const node of screen.queryAllByText(/Severity: Unknown/)) {
      expect(node.closest(".card")).toBeNull();
      expect(node.closest("details")).toBe(details);
    }
    expect(document.body.textContent?.toLowerCase().includes("safe")).toBe(false);
  });

  it("keeps unchecked names and same-ingredient warnings outside the closed results", async () => {
    const store = await freshStore();
    await putPhrase(store, "med-combi", "Combiflam");
    await putPhrase(store, "med-ibu", "Ibuprofen");
    await putPhrase(store, "med-z", "Zyqorvax 10");
    renderScreen(<MedicinesScreen />, { store });
    const unchecked = await screen.findByText("Could not check Zyqorvax 10. The data does not cover this medicine.");
    const same = await screen.findByText(/contain Ibuprofen/);
    expect(unchecked.closest("details")).toBeNull();
    expect(same.closest("details")).toBeNull();
    const details = screen.queryByText(/Other results \(/)?.closest("details") ?? null;
    if (details) expect(details).not.toHaveAttribute("open");
    expect(screen.getByRole("heading", { name: "Current medicines" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check this medicine" })).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase().includes("safe")).toBe(false);
  });

  it("checks a confirmed match by every resolved generic and leaves a mixed one unchecked", async () => {
    const store = await freshStore();
    await store.putMedicine(
      createMedicineRecord({
        id: "med-z",
        phraseAsSaid: "Zyqorvax",
        origin: "user",
        now: NOW,
        resolved: {
          confidence: "unknown",
          brandName: "Zyqorvax",
          matchedName: "Zyqorvax",
          ingredients: [{ genericId: "not-a-real-id", genericName: "Ibuprofen" }],
        },
      }),
    );
    await putPhrase(store, "med-asp", "Aspirin");
    const checked = renderScreen(<MedicinesScreen />, { store });
    expect(await screen.findByText(/Severity: Major/)).toBeInTheDocument();
    expect(screen.queryByText(/Could not check Zyqorvax/)).not.toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase().includes("safe")).toBe(false);
    checked.unmount();

    const mixed = await freshStore();
    await mixed.putMedicine(
      createMedicineRecord({
        id: "med-mix",
        phraseAsSaid: "Zyqorvax mix",
        origin: "user",
        now: NOW,
        resolved: {
          confidence: "unknown",
          brandName: "Zyqorvax mix",
          matchedName: "Zyqorvax mix",
          ingredients: [
            { genericId: "not-a-real-id", genericName: "Ibuprofen" },
            { genericId: "also-fake", genericName: "Zyqorvaxium" },
          ],
        },
      }),
    );
    await putPhrase(mixed, "med-asp", "Aspirin");
    renderScreen(<MedicinesScreen />, { store: mixed });
    expect(await screen.findByText("Could not check Zyqorvax mix. The data does not cover this medicine.")).toBeInTheDocument();
    expect(screen.queryByText(/Severity: Major/)).not.toBeInTheDocument();
  });
});
