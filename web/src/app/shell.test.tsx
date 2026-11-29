import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { bodyRoutes } from "../screens/body/routes";
import { homeRoutes } from "../screens/home/routes";
import { mindRoutes } from "../screens/mind/routes";
import { settingsRoutes } from "../screens/settings/routes";
import { uploadRoutes } from "../screens/upload/routes";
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
];

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell />
    </MemoryRouter>,
  );
}

const builtPaths = new Set(["/visit", "/upload"]);

describe("app shell", () => {
  for (const route of routes) {
    it(`renders ${route.title}`, () => {
      renderAt(route.path);
      expect(screen.getByRole("heading", { level: 1, name: route.title })).toBeInTheDocument();
      if (!builtPaths.has(route.path)) {
        expect(screen.getByText(NOT_BUILT)).toBeInTheDocument();
      }
    });
  }

  it("renders a plain not-found screen", () => {
    renderAt("/not-a-page");
    expect(screen.getByRole("heading", { level: 1, name: "Not found" })).toBeInTheDocument();
    expect(screen.getByText("This page doesn't exist.")).toBeInTheDocument();
    expect(screen.queryByText(NOT_BUILT)).not.toBeInTheDocument();
  });

  it("changes the section links with the Body and Mind switch", async () => {
    const user = userEvent.setup();
    renderAt("/");
    expect(screen.getByRole("link", { name: "Tell" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Medicines" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Patterns" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mind" }));
    expect(screen.getByRole("link", { name: "Mind check-in" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Patterns" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Therapy session" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Tell" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Body" }));
    expect(screen.getByRole("link", { name: "Tell" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Visit" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upload" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Patterns" })).not.toBeInTheDocument();
  });
});
