import type { ReactNode } from "react";
import { Card } from "./card";
import { Notice } from "./notice";

export const NOT_BUILT = "This screen isn't built yet.";

export function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="screen">
      <h1>{title}</h1>
      {children}
    </section>
  );
}

export function UnbuiltScreen({ title }: { title: string }) {
  return (
    <Screen title={title}>
      <Card>
        <Notice>{NOT_BUILT}</Notice>
      </Card>
    </Screen>
  );
}
