import { useEffect, useRef, type ReactNode } from "react";

export function ScrollTarget({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
    node.focus();
  }, []);
  return (
    <div ref={ref} className="panel" tabIndex={-1}>
      {children}
    </div>
  );
}
