import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { bodyRoutes } from "../screens/body/routes";
import { homeRoutes } from "../screens/home/routes";
import { mindRoutes } from "../screens/mind/routes";
import { settingsRoutes } from "../screens/settings/routes";
import { uploadRoutes } from "../screens/upload/routes";
import { threadRoutes } from "../screens/thread/routes";
import { visitRoutes } from "../screens/visit/routes";
import { NOT_BUILT } from "../ui/screen";
import { AppShell } from "./shell";

const routes = [
  ...homeRoutes,
  ...bodyRoutes,
  ...visitRoutes,
  ...uploadRoutes,
  ...mindRoutes,
  ...settingsRoutes,
  ...threadRoutes,
];

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell />
    </MemoryRouter>,
  );
}

const built = new Set(["/", "/tell", "/memory", "/medicines", "/settings", "/visit", "/upload", "/mind", "/patterns", "/therapy", "/thread"]);

describe("app shell", () => {
  for (const route of routes) {
    it(`renders ${route.title}`, () => {
      renderAt(route.path);
      expect(screen.getByRole("heading", { level: 1, name: route.title })).toBeInTheDocument();
      if (built.has(route.path)) expect(screen.queryByText(NOT_BUILT)).not.toBeInTheDocument();
      else expect(screen.getByText(NOT_BUILT)).toBeInTheDocument();
    });
  }

  it("renders a plain not-found screen", () => {
    renderAt("/not-a-page");
    expect(screen.getByRole("heading", { level: 1, name: "Not found" })).toBeInTheDocument();
    expect(screen.getByText("This page doesn't exist.")).toBeInTheDocument();
    expect(screen.queryByText(NOT_BUILT)).not.toBeInTheDocument();
  });

  it("opens the chat from home and keeps only a few places in the side panel", async () => {
    const user = userEvent.setup();
    renderAt("/");
    expect(screen.getByRole("link", { name: "Talk to Mom" })).toHaveAttribute("href", "/tell");
    await user.click(screen.getByRole("button", { name: "Mind" }));
    expect(screen.getByRole("link", { name: "Talk to Mom" })).toHaveAttribute("href", "/mind");
  });

  it("switches the chat between Body and Mind", async () => {
    const user = userEvent.setup();
    renderAt("/tell");
    const primary = screen.getByRole("navigation", { name: "Primary" });
    expect(within(primary).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(primary).getByRole("link", { name: "Visit" })).toBeInTheDocument();
    expect(within(primary).getByRole("link", { name: "Medicines" })).toBeInTheDocument();
    expect(within(primary).getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(within(primary).queryByRole("link", { name: "Patterns" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upload a recording" })).toHaveAttribute("href", "/upload");

    await user.click(screen.getByRole("button", { name: "Mind" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Mind check-in" })).toBeInTheDocument();
    const mindNav = screen.getByRole("navigation", { name: "Primary" });
    expect(within(mindNav).getByRole("link", { name: "Patterns" })).toBeInTheDocument();
    expect(within(mindNav).getByRole("link", { name: "Therapy session" })).toBeInTheDocument();
    expect(within(mindNav).queryByRole("link", { name: "Visit" })).not.toBeInTheDocument();
  });
});
