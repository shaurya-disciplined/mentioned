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

const built = new Set(["/", "/tell", "/memory", "/medicines", "/settings", "/visit", "/upload", "/mind", "/patterns", "/therapy"]);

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

  it("changes the section links with the Body and Mind switch", async () => {
    const user = userEvent.setup();
    renderAt("/");
    expect(screen.getByRole("link", { name: "Tell" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Medicines" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Patterns" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mind" }));
    expect(screen.getAllByRole("link", { name: "Mind check-in" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Patterns" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Therapy session" }).length).toBeGreaterThan(0);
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
