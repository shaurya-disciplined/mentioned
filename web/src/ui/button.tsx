import type { ComponentProps } from "react";

/* A button whose label is in progress ("Saving...") spins on its own, so no waiting state can be missed. */
export function Button({ className, type = "button", ...props }: ComponentProps<"button">) {
  const working = typeof props.children === "string" && /(\.\.\.|…)$/.test(props.children);
  const classes = ["button", className, working ? "is-working" : ""].filter(Boolean).join(" ");
  return <button type={type} className={classes} aria-busy={working || undefined} {...props} />;
}
