import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeScreen } from "./home";
import { freshStore, renderScreen, sampleStore } from "../test-utils";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

describe("home", () => {
  it("shows the sample on the body side and opens an entry", async () => {
    const store = await sampleStore();
    renderScreen(<HomeScreen />, { store });
    expect(await screen.findByText("Made-up sample data. Not your record.")).toBeInTheDocument();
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

  it("renders the staggered hero with spaces, travelling thread, four stops, and curved ribbon on body", async () => {
    const store = await sampleStore();
    const { container } = renderScreen(<HomeScreen />, { store });
    expect(await screen.findByText("Kuch reh toh nahi gaya?")).toBeInTheDocument();
    const lineTexts = Array.from(container.querySelectorAll(".home-opener-line-words")).map((el) => el.textContent);
    expect(lineTexts[0]).toContain("Kuch reh");
    expect(lineTexts[1]).toContain("toh nahi");
    expect(lineTexts[2]).toContain("gaya?");
    expect(lineTexts[2]).toContain("English · Hindi · Hinglish");

    expect(screen.getAllByRole("link", { name: "Just mention it" })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Tell" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Talk to Mom" })).not.toBeInTheDocument();

    const headings = screen.getAllByRole("heading", { level: 2 }).map((el) => el.textContent?.replace(/\s+/g, " ").trim());
    expect(headings).toEqual([
      "3 AM thought",
      "Said, kept.",
      "Walk in ready.",
      "Sab bataya?",
      "Things you might ask",
    ]);

    expect(screen.getAllByText(/3 AM TO CLINIC · WALK IN READY/).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector(".home-ribbon-spinner")).toBeInTheDocument();
    expect(container.querySelector(".home-thread-back")).toBeInTheDocument();
    expect(container.querySelectorAll(".home-stop-knot")).toHaveLength(4);
    expect(container.querySelector(".home-drawing-faq-mom")).toBeInTheDocument();
  });

  it("renders the hero, stops, curved ribbon, and FAQ on mind", async () => {
    const store = await sampleStore();
    const { container } = renderScreen(<HomeScreen />, { store, section: "mind" });
    expect(await screen.findByText("Sab theek hai na?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a check-in" })).toHaveAttribute("href", "/mind");
    expect(screen.queryByRole("link", { name: "Tell" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Talk to Mom" })).not.toBeInTheDocument();

    const headings = screen.getAllByRole("heading", { level: 2 }).map((el) => el.textContent?.replace(/\s+/g, " ").trim());
    expect(headings).toEqual([
      "This week",
      "Again, again.",
      "The hour.",
      "Nothing lost.",
      "Things you might ask",
    ]);
    expect(screen.getAllByText(/HOW IT WENT · BRING IT IN/).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector(".home-ribbon-spinner")).toBeInTheDocument();
  });

  it("opens first FAQ by default and toggles Mom chat bubbles with verified facts", async () => {
    const user = userEvent.setup();
    const store = await freshStore();
    renderScreen(<HomeScreen />, { store });
    await screen.findByRole("heading", { level: 2, name: "Things you might ask" });

    const first = { label: "What does Mentioned do?", match: /English, Hindi, or Hinglish/ };
    const rest = [
      { label: "Where does my data live?", match: /Records stay in this browser.*stores and logs no content/ },
      { label: "Does it diagnose or prescribe?", match: /never diagnoses or prescribes/ },
      { label: "Where do medicine clashes come from?", match: /DDInter 2\.0 data, not from the AI/ },
      { label: "When are visits recorded?", match: /only after your doctor agrees/ },
      { label: "Do I need an account?", match: /No account needed/ },
      { label: "Who is it for?", match: /adults 18 and over/ },
      { label: "What if I am in a crisis?", match: /Tele-MANAS/ },
    ] as const;

    const firstBtn = screen.getByRole("button", { name: first.label });
    expect(firstBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(first.match)).toBeInTheDocument();

    await user.click(firstBtn);
    expect(firstBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(first.match)).not.toBeInTheDocument();

    for (const item of rest) {
      const btn = screen.getByRole("button", { name: item.label });
      expect(btn).toHaveAttribute("aria-expanded", "false");
      await user.click(btn);
      expect(btn).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByText(item.match)).toBeInTheDocument();
    }

    expect(screen.getByRole("link", { name: "14416" })).toHaveAttribute("href", "tel:14416");
    expect(screen.getByRole("link", { name: "112" })).toHaveAttribute("href", "tel:112");
  });

  it("shows everything finished and still under prefers-reduced-motion", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });

    const store = await freshStore();
    const { container } = renderScreen(<HomeScreen />, { store });
    await screen.findByText("Nothing here yet. When you mention something, it will show up here.");

    const journey = container.querySelector<HTMLElement>(".home-journey");
    expect(journey).toHaveAttribute("data-reduced", "true");
    expect(journey?.style.getPropertyValue("--thread-p")).toBe("1");

    const knots = Array.from(container.querySelectorAll<HTMLElement>(".home-stop-knot"));
    expect(knots).toHaveLength(4);
    for (const knot of knots) {
      expect(knot).toHaveAttribute("data-tied", "true");
    }
  });
});

describe("home heading", () => {
  it("renders the heading before records load", async () => {
    const store = await freshStore();
    renderScreen(<HomeScreen />, { store });
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeInTheDocument();
  });
});
