import { useState } from "react";
import { Link, Route, Routes, useLocation } from "react-router";
import { PRODUCT_NAME, TAGLINE } from "@mentioned/core/contract";
import { bodyRoutes } from "../screens/body/routes";
import { homeRoutes } from "../screens/home/routes";
import { mindRoutes } from "../screens/mind/routes";
import { settingsRoutes } from "../screens/settings/routes";
import { threadRoutes } from "../screens/thread/routes";
import type { ScreenRoute, Section } from "../screens/types";
import { uploadRoutes } from "../screens/upload/routes";
import { visitRoutes } from "../screens/visit/routes";
import { Card } from "../ui/card";
import { CrisisProvider } from "../ui/crisis";
import { MicIcon } from "../ui/icons";
import { Notice } from "../ui/notice";
import { Screen } from "../ui/screen";
import { SegmentedSwitch } from "../ui/switch";
import { ThreadMark } from "../ui/thread";
import { ChatLayout } from "./chat-layout";
import { SectionContext } from "./section";
import "../ui/tokens.css";
import "../ui/ui.css";
import "../ui/screens.css";
import "../ui/story.css";
import "../ui/shell.css";
import "../ui/chat.css";

const appRoutes: ScreenRoute[] = [
  ...bodyRoutes,
  ...visitRoutes,
  ...uploadRoutes,
  ...mindRoutes,
  ...settingsRoutes,
  ...threadRoutes,
];
const routes: ScreenRoute[] = [...homeRoutes, ...appRoutes];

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
  const { pathname, search } = useLocation();
  const routeSection =
    routes.find((route) => route.path === pathname)?.section ??
    (pathname === "/thread" ? (new URLSearchParams(search).get("kind") === "mind" ? "mind" : "body") : undefined);
  const [choice, setChoice] = useState<{ path: string; section: Section } | null>(null);
  const section: Section =
    choice?.path === pathname ? choice.section : (routeSection ?? choice?.section ?? "body");
  const isHome = pathname === "/";
  const pick = (next: Section) => setChoice({ path: pathname, section: next });

  const screens = (
    <CrisisProvider>
      <Routes>
        {routes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </CrisisProvider>
  );

  return (
    <SectionContext.Provider value={section}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {isHome ? (
        <div className="shell" data-section={section} data-home="true">
          <header className="topbar">
            <Link className="brand-name" to="/" viewTransition>
              <ThreadMark className="brand-mark" />
              <span>{PRODUCT_NAME}</span>
            </Link>
            <SegmentedSwitch
              label="Section"
              value={section}
              options={[
                { value: "body", label: "Body" },
                { value: "mind", label: "Mind" },
              ]}
              onChange={pick}
            />
            <Link className="topbar-talk" to={section === "body" ? "/tell" : "/mind"} viewTransition aria-label="Talk to Mom">
              <MicIcon className="topbar-talk-icon" />
              <span>Talk to Mom</span>
            </Link>
          </header>
          <main id="main" className="stage">
            {screens}
          </main>
          <footer className="close">
            <p className="close-word" aria-hidden="true">
              {TAGLINE}
            </p>
            <div className="close-foot">
              <ThreadMark className="close-mark" />
              <p>Saved only in this browser. It never diagnoses or prescribes: your doctor or therapist decides.</p>
            </div>
          </footer>
        </div>
      ) : (
        <div className="shell" data-section={section} data-home="false">
          <ChatLayout section={section} onSection={pick}>
            {(chatKey) => (
              <main id="main" className="app-stage" key={chatKey}>
                {screens}
              </main>
            )}
          </ChatLayout>
        </div>
      )}
    </SectionContext.Provider>
  );
}
