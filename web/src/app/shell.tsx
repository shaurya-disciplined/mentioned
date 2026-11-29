import { useState } from "react";
import { Link, Route, Routes, useLocation } from "react-router";
import { PRODUCT_NAME, TAGLINE } from "@mentioned/core/contract";
import { bodyRoutes } from "../screens/body/routes";
import { homeRoutes } from "../screens/home/routes";
import { mindRoutes } from "../screens/mind/routes";
import { settingsRoutes } from "../screens/settings/routes";
import type { ScreenRoute, Section } from "../screens/types";
import { uploadRoutes } from "../screens/upload/routes";
import { visitRoutes } from "../screens/visit/routes";
import { Card } from "../ui/card";
import { CrisisProvider } from "../ui/crisis";
import { Navigation } from "../ui/navigation";
import { Notice } from "../ui/notice";
import { Screen } from "../ui/screen";
import { SegmentedSwitch } from "../ui/switch";
import { SectionContext } from "./section";
import "../ui/tokens.css";
import "../ui/ui.css";
import "../ui/screens.css";

const routes: ScreenRoute[] = [
  ...homeRoutes,
  ...bodyRoutes,
  ...visitRoutes,
  ...uploadRoutes,
  ...mindRoutes,
  ...settingsRoutes,
];

function NotFound() {
  return (
    <Screen title="Not found">
      <Card>
        <Notice>This page doesn't exist.</Notice>
      </Card>
    </Screen>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  const routeSection = routes.find((route) => route.path === pathname)?.section;
  const [choice, setChoice] = useState<{ path: string; section: Section } | null>(null);
  const section: Section =
    choice?.path === pathname ? choice.section : (routeSection ?? choice?.section ?? "body");

  const links = routes
    .filter((route) => route.nav && (route.section === undefined || route.section === section))
    .map((route) => ({ to: route.path, label: route.label }));

  return (
    <SectionContext.Provider value={section}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="shell">
        <header className="header">
          <div className="brand">
            <Link className="brand-name" to="/">
              {PRODUCT_NAME}
            </Link>
            <p className="tagline">{TAGLINE}</p>
          </div>
          <SegmentedSwitch
            label="Section"
            value={section}
            options={[
              { value: "body", label: "Body" },
              { value: "mind", label: "Mind" },
            ]}
            onChange={(next) => setChoice({ path: pathname, section: next })}
          />
        </header>
        <Navigation links={links} />
        <main id="main">
          <CrisisProvider>
            <Routes>
              {routes.map((route) => (
                <Route key={route.path} path={route.path} element={route.element} />
              ))}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </CrisisProvider>
        </main>
      </div>
    </SectionContext.Provider>
  );
}
