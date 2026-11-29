import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { crisisKeywords } from "@mentioned/core/safety";
import { Button } from "./button";

type CrisisApi = {
  considerLive: (text: string) => void;
  considerAnswer: (text: string, serverCrisis?: boolean) => void;
  show: () => void;
};

const noop: CrisisApi = {
  considerLive() {},
  considerAnswer() {},
  show() {},
};

const CrisisContext = createContext<CrisisApi>(noop);
const CrisisOpenContext = createContext<boolean>(false);

export function useCrisis(): CrisisApi {
  return useContext(CrisisContext);
}

export function useCrisisOpen(): boolean {
  return useContext(CrisisOpenContext);
}

export function CrisisCard({ onDismiss }: { onDismiss: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof node.scrollIntoView !== "function") return;
    node.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div
      ref={ref}
      className="card crisis"
      role="region"
      aria-label="Help is available"
      aria-live="assertive"
      tabIndex={-1}
    >
      <p>If you need someone to talk to now, these lines are open. This is not a diagnosis.</p>
      <div className="row">
        <a className="button button-primary" href="tel:14416">
          Tele-MANAS 14416
        </a>
        <a className="button" href="tel:112">
          Emergency 112
        </a>
        <Button onClick={onDismiss}>Dismiss</Button>
      </div>
    </div>
  );
}

export function CrisisProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const live = useRef("");
  const suppressed = useRef<string | null>(null);
  const api = useMemo<CrisisApi>(
    () => ({
      considerLive(text: string) {
        live.current = text;
        if (!crisisKeywords(text)) return;
        if (suppressed.current === text) return;
        setOpen(true);
      },
      considerAnswer(text: string, serverCrisis = false) {
        if (!crisisKeywords(text) && !serverCrisis) return;
        setOpen(true);
      },
      show() {
        setOpen(true);
      },
    }),
    [],
  );

  return (
    <CrisisContext.Provider value={api}>
      <CrisisOpenContext.Provider value={open}>
        {open ? (
          <CrisisCard
            onDismiss={() => {
              suppressed.current = live.current;
              setOpen(false);
            }}
          />
        ) : null}
        {children}
      </CrisisOpenContext.Provider>
    </CrisisContext.Provider>
  );
}
