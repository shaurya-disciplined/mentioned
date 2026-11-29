import { z } from "zod";
import { ERROR_MESSAGE_MAX_CHARS, RETRY_AFTER_MAX_SECONDS } from "./limits";

export const ERROR_MESSAGES = {
  ai_busy: "AI is busy. Try again in a moment.",
  voice_not_set: "Voice is not set.",
  invalid_request: "That request is not valid.",
  too_large: "That is too large to send.",
} as const;

/** One fixed status per code. Upstream text never goes in the envelope. */
export const ERROR_STATUS = {
  ai_busy: 503,
  voice_not_set: 409,
  invalid_request: 400,
  too_large: 413,
} as const;

export const TOO_LARGE_ISSUE = "too_large";
export const INVALID_ISSUE = "invalid_request";

export type ApiErrorCode = keyof typeof ERROR_MESSAGES;

export type ApiError =
  | {
      code: "ai_busy";
      message: (typeof ERROR_MESSAGES)["ai_busy"];
      retryAfterSeconds?: number;
    }
  | { code: "voice_not_set"; message: (typeof ERROR_MESSAGES)["voice_not_set"] }
  | { code: "invalid_request"; message: (typeof ERROR_MESSAGES)["invalid_request"] }
  | { code: "too_large"; message: (typeof ERROR_MESSAGES)["too_large"] };

export function apiError(code: "ai_busy", retryAfterSeconds?: number): Extract<ApiError, { code: "ai_busy" }>;
export function apiError(code: Exclude<ApiErrorCode, "ai_busy">): Exclude<ApiError, { code: "ai_busy" }>;
export function apiError(code: ApiErrorCode, retryAfterSeconds?: number): ApiError {
  if (code === "ai_busy") {
    if (retryAfterSeconds === undefined) return { code, message: ERROR_MESSAGES.ai_busy };
    return { code, message: ERROR_MESSAGES.ai_busy, retryAfterSeconds };
  }
  if (code === "voice_not_set") return { code, message: ERROR_MESSAGES.voice_not_set };
  if (code === "invalid_request") return { code, message: ERROR_MESSAGES.invalid_request };
  return { code, message: ERROR_MESSAGES.too_large };
}

const wireMessage = z.string().max(ERROR_MESSAGE_MAX_CHARS);
const retryAfter = z
  .number()
  .int()
  .min(0)
  .max(RETRY_AFTER_MAX_SECONDS);

export const apiErrorEnvelopeSchema = z.strictObject({
  error: z.discriminatedUnion("code", [
    z.strictObject({
      code: z.literal("ai_busy"),
      message: wireMessage,
      retryAfterSeconds: retryAfter.optional(),
    }),
    z.strictObject({
      code: z.literal("voice_not_set"),
      message: wireMessage,
    }),
    z.strictObject({
      code: z.literal("invalid_request"),
      message: wireMessage,
    }),
    z.strictObject({
      code: z.literal("too_large"),
      message: wireMessage,
    }),
  ]),
});

export type ApiErrorEnvelope = z.infer<typeof apiErrorEnvelopeSchema>;

export function issueKind(error: { issues: { message: string }[] }): "too_large" | "invalid_request" {
  for (const issue of error.issues) {
    if (issue.message === TOO_LARGE_ISSUE) return "too_large";
  }
  return "invalid_request";
}
