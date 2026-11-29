import type { ComponentProps } from "react";

export function Button({ className, type = "button", ...props }: ComponentProps<"button">) {
  const classes = className ? `button ${className}` : "button";
  return <button type={type} className={classes} {...props} />;
}
