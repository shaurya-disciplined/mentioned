import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { PRODUCT_NAME } from "@mentioned/core/contract";
import type { Section } from "../screens/types";
import { tellSessionStore } from "../screens/body/tell-session";
import { mindSessionStore } from "../screens/mind/mind-session";
import { dayLabel } from "../screens/body/format";
import { SampleNotice } from "../screens/sample-notice";
import { useScreenServices } from "../screens/services";
import { hasUnsavedWords } from "../screens/shared/interview-session";
import { useStoreQuery } from "../store";
import { ConfirmPanel } from "../ui/confirm";
import { NAV_ICONS } from "../ui/navigation";
import { SegmentedSwitch } from "../ui/switch";
import { ThreadMark } from "../ui/thread";

type Thread = { id: string; title: string; at: string; to: string };

/*
  The app is one chat, the way every AI chat app works: a side panel with New chat, Body or Mind,
  and every past conversation as its own thread; the conversation and the composer on the right.
*/
export function ChatLayout({
  section,
  onSection,
  children,
}: {
  section: Section;
  onSection: (next: Section) => void;
  children: (chatKey: number) => ReactNode;
}) {
  const { store } = useScreenServices();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [chatKey, setChatKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const meta = useStoreQuery("side-meta", (current) => current.getMeta(), store);

  const threads = useStoreQuery(
    `threads-${section}`,
    async (current): Promise<Thread[]> => {
      if (section === "body") {
        const [entries, reports, allergies] = await Promise.all([
          current.listEntries(),
          current.listReports(),
          current.listAllergies(),
        ]);
        return [
          ...entries.map((item) => ({ kind: "body", id: item.id, title: item.title, at: item.at })),
          ...reports.map((item) => ({ kind: "report", id: item.id, title: item.title, at: item.at })),
          ...allergies.map((item) => ({ kind: "allergy", id: item.id, title: item.substance, at: item.at })),
        ]
          .sort((a, b) => b.at.localeCompare(a.at))
          .map(({ kind, ...item }) => ({ ...item, to: `/thread?kind=${kind}&id=${encodeURIComponent(item.id)}` }));
      }
      const checkIns = await current.listMindCheckIns();
      return checkIns.map((checkIn) => ({
        id: checkIn.id,
        title: checkIn.summary,
        at: checkIn.at,
        to: `/thread?kind=mind&id=${encodeURIComponent(checkIn.id)}`,
      }));
    },
    store,
  );

  const chatPath = section === "body" ? "/tell" : "/mind";
  const here = `${pathname}${search}`;

  function askNewChat() {
    const unsaved =
      section === "body" ? hasUnsavedWords(tellSessionStore.read()) : hasUnsavedWords(mindSessionStore.read());
    if (!unsaved) {
      newChat();
      return;
    }
    setOpen(true);
    setConfirming(true);
  }

  function newChat() {
    setConfirming(false);
    (section === "body" ? tellSessionStore : mindSessionStore).reset();
    setChatKey((key) => key + 1);
    setOpen(false);
    void navigate(chatPath, { viewTransition: true });
  }

  const extras =
    section === "body"
      ? [
          { to: "/visit", label: "Visit" },
          { to: "/medicines", label: "Medicines" },
        ]
      : [
          { to: "/therapy", label: "Therapy session" },
          { to: "/patterns", label: "Patterns" },
        ];

  return (
    <div className={open ? "app is-open" : "app"}>
      <aside className="side" aria-label="Conversations">
        <div className="side-top">
          <Link className="side-brand" to="/" viewTransition>
            <ThreadMark className="brand-mark" />
            <span>{PRODUCT_NAME}</span>
          </Link>
          <button type="button" className="side-close" aria-label="Close the side panel" onClick={() => setOpen(false)}>
            ×
          </button>
        </div>
        <button type="button" className="new-chat" onClick={askNewChat}>
          <span aria-hidden="true">+</span> New chat
        </button>
        {confirming ? (
          <ConfirmPanel
            title="Start a new chat?"
            body="This conversation isn't saved yet. Starting a new one throws it away."
            confirmLabel="Throw away"
            onConfirm={newChat}
            onCancel={() => setConfirming(false)}
          />
        ) : null}
        <SegmentedSwitch
          label="Section"
          value={section}
          options={[
            { value: "body", label: "Body" },
            { value: "mind", label: "Mind" },
          ]}
          onChange={(next) => {
            onSection(next);
            setChatKey((key) => key + 1);
            void navigate(next === "body" ? "/tell" : "/mind", { viewTransition: true });
          }}
        />
        <nav aria-label="Primary" className="side-nav">
          <p className="side-heading">{section === "body" ? "Your body threads" : "Your mind threads"}</p>
          {section === "body" ? <SampleNotice lifecycle={meta.data?.lifecycle} /> : null}
          <ul className="threads">
            {(threads.data ?? []).map((thread) => (
              <li key={thread.id}>
                <Link
                  className={here === thread.to ? "thread-link active" : "thread-link"}
                  to={thread.to}
                  viewTransition
                  onClick={() => setOpen(false)}
                >
                  <span className="thread-title">{thread.title}</span>
                  <span className="thread-at">{dayLabel(thread.at)}</span>
                </Link>
              </li>
            ))}
            {threads.data && threads.data.length === 0 ? (
              <li className="threads-empty">Your conversations will show up here.</li>
            ) : null}
          </ul>
          <ul className="side-extras">
            <li>
              <NavLink
                className={({ isActive }) => (isActive ? "side-extra active" : "side-extra")}
                to="/"
                end
                viewTransition
                onClick={() => setOpen(false)}
              >
                {NAV_ICONS["/"]}
                <span>Home</span>
              </NavLink>
            </li>
            {extras.map((extra) => (
              <li key={extra.to}>
                <NavLink
                  className={({ isActive }) => (isActive ? "side-extra active" : "side-extra")}
                  to={extra.to}
                  end
                  viewTransition
                  onClick={() => setOpen(false)}
                >
                  {NAV_ICONS[extra.to]}
                  <span>{extra.label}</span>
                </NavLink>
              </li>
            ))}
            <li>
              <NavLink
                className={({ isActive }) => (isActive ? "side-extra active" : "side-extra")}
                to="/settings"
                end
                viewTransition
                onClick={() => setOpen(false)}
              >
                {NAV_ICONS["/settings"]}
                <span>Settings</span>
              </NavLink>
            </li>
          </ul>
        </nav>
        <p className="side-note">Saved only in this browser. It never diagnoses or prescribes: your doctor or therapist decides.</p>
      </aside>
      <div className="app-main">
        <div className="app-bar">
          <button type="button" className="side-open" aria-label="Open the side panel" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
              <path d="M4 7h16M4 12h16M4 17h10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
          <span className="app-bar-title">{section === "body" ? "Body" : "Mind"}</span>
          <button type="button" className="app-bar-new" aria-label="New chat" onClick={askNewChat}>
            +
          </button>
        </div>
        {children(chatKey)}
      </div>
      <button type="button" className="side-scrim" aria-label="Close the side panel" tabIndex={-1} onClick={() => setOpen(false)} />
    </div>
  );
}
