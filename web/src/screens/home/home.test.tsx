import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomeScreen } from "./home";
import { freshStore, renderScreen, sampleStore } from "../test-utils";

describe("home", () => {
  it("shows the sample on the body side and opens an entry", async () => {
    const store = await sampleStore();
    renderScreen(<HomeScreen />, { store });
    expect(await screen.findByText("This is a made-up sample, so you can look around. It is not your record.")).toBeInTheDocument();
    const entry = await screen.findByRole("link", {
      name: "Subah uthte hi halka chakkar (brief lightheadedness)",
    });
    expect(entry).toHaveAttribute("href", "/memory?focus=sample-ent-dizzy");
    expect(screen.getByText("Physician follow-up — lab review & BP check")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Just mention it" })).toHaveAttribute("href", "/tell");
    expect(screen.getByRole("link", { name: "Open visit" })).toHaveAttribute("href", "/visit");
  });

  it("shows a calm empty state", async () => {
    const store = await freshStore();
    renderScreen(<HomeScreen />, { store });
    expect(await screen.findByText("Nothing here yet. When you mention something, it will show up here.")).toBeInTheDocument();
    expect(screen.getByText("No visit is planned.")).toBeInTheDocument();
    expect(screen.queryByText(/made-up sample/)).not.toBeInTheDocument();
  });

  it("shows mind records and links", async () => {
    const store = await sampleStore();
    renderScreen(<HomeScreen />, { store, section: "mind" });
    expect(
      await screen.findByText(
        "Quiet evening and solid 7+ hours of sleep; work stress feels much more manageable than a month ago.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Next therapy session — keeping boundaries steady")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mind check-in" })).toHaveAttribute("href", "/mind");
    expect(screen.getByRole("link", { name: "Patterns" })).toHaveAttribute("href", "/patterns");
    expect(screen.getByRole("link", { name: "Therapy session" })).toHaveAttribute("href", "/therapy");
    expect(screen.queryByRole("link", { name: "Just mention it" })).not.toBeInTheDocument();
  });

  it("shows the mind empty state", async () => {
    const store = await freshStore();
    renderScreen(<HomeScreen />, { store, section: "mind" });
    expect(await screen.findByText("No check-ins yet.")).toBeInTheDocument();
    expect(screen.getByText("No session is planned.")).toBeInTheDocument();
  });
});

describe("home heading", () => {
  it("renders the heading before records load", async () => {
    const store = await freshStore();
    renderScreen(<HomeScreen />, { store });
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeInTheDocument();
  });
});
