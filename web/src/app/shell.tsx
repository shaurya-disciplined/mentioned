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
import { Navigation, type NavItem } from "../ui/navigation";
import { Notice } from "../ui/notice";
import { Screen } from "../ui/screen";
import { SegmentedSwitch } from "../ui/switch";
import { ThreadMark } from "../ui/thread";
import { SectionContext } from "./section";
import "../ui/tokens.css";
import "../ui/ui.css";
import "../ui/screens.css";
import "../ui/story.css";

const routes: ScreenRoute[] = [
  ...homeRoutes,
  ...bodyRoutes,
  ...visitRoutes,
  ...uploadRoutes,
  ...mindRoutes,
  ...settingsRoutes,
];

/* Navigation copy: the order follows the story, and every place says what it is for. */
const NAV_COPY: Record<string, { hint: string; group?: string }> = {
  "/": { hint: "The whole story" },
  "/tell": { hint: "Say it when it happens", group: "1 · It happens" },
  "/memory": { hint: "Your words, as you said them", group: "2 · It keeps your words" },
  "/medicines": { hint: "What you take, any clashes", group: "2 · It keeps your words" },
  "/visit": { hint: "Brief, record, what went unsaid", group: "3 · In the chair" },
  "/upload": { hint: "Bring a phone recording", group: "3 · In the chair" },
  "/mind": { hint: "How the week really went", group: "1 · Between sessions" },
  "/patterns": { hint: "What keeps coming back", group: "2 · Patterns" },
  "/therapy": { hint: "Prepare, record, what didn't come up", group: "3 · In the room" },
  "/settings": { hint: "Language, voice and your data" },
};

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

  const links: NavItem[] = routes
    .filter((route) => route.nav && (route.section === undefined || route.section === section))
    .map((route) => ({ to: route.path, label: route.label, ...NAV_COPY[route.path] }));

  return (
    <SectionContext.Provider value={section}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="shell" data-section={section}>
        <header className="rail">
          <div className="rail-head">
            <div className="brand">
              <Link className="brand-name" to="/">
                <ThreadMark className="brand-mark" />
                <span>{PRODUCT_NAME}</span>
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
          </div>
          <Navigation links={links} />
          <p className="rail-note">Your records are saved only in this browser.</p>
        </header>
        <main id="main" className="stage">
          <CrisisProvider>
            <Routes>
              {routes.map((route) => (
                <Route key={route.path} path={route.path} element={route.element} />
              ))}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </CrisisProvider>
          <footer className="stage-close">
            <ThreadMark className="stage-close-mark" />
            <p>
              Mentioned helps you remember and ask. It never diagnoses or prescribes: your doctor or therapist decides.
            </p>
          </footer>
        </main>
      </div>
    </SectionContext.Provider>
  );
}
