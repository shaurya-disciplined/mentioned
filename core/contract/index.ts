export const PRODUCT_NAME = "Mentioned";
export const TAGLINE = "Just mention it.";

export type HealthResponse = { ok: true };

export function healthBody(): HealthResponse {
  return { ok: true };
}

export type NotFoundResponse = { error: "not_found" };

export function notFoundBody(): NotFoundResponse {
  return { error: "not_found" };
}

export * from "./base64";
export * from "./clash";
export * from "./common";
export * from "./errors";
export * from "./history";
export * from "./ids";
export * from "./limits";
export * from "./parse";
export * from "./tasks";
