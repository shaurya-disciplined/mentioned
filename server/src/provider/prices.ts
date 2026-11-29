import { DEEPSEEK_MODEL, FULL_STT_MODEL, HAIKU_MODEL, SPEECH_GATE_MODEL } from "../config";

const PER_MILLION: Record<string, { in: number; out: number }> = {
  [SPEECH_GATE_MODEL]: { in: 0.25, out: 1.5 },
  [FULL_STT_MODEL]: { in: 0.75, out: 3.75 },
  [HAIKU_MODEL]: { in: 0.1, out: 0.5 },
  [DEEPSEEK_MODEL]: { in: 0.14, out: 0.42 },
};

export function listCostUsd(model: string, inTokens: number, outTokens: number): number {
  const price = PER_MILLION[model];
  if (!price) return 0;
  const inCount = Number.isFinite(inTokens) && inTokens > 0 ? inTokens : 0;
  const outCount = Number.isFinite(outTokens) && outTokens > 0 ? outTokens : 0;
  return (inCount * price.in + outCount * price.out) / 1_000_000;
}

export function estimateCallUsd(model: string, inputChars: number, maxTokens: number, audioSeconds: number): number {
  const audioTokens = Math.ceil(Math.max(0, audioSeconds) * 64);
  const inTokens = Math.ceil(Math.max(0, inputChars) / 3) + audioTokens + 400;
  const expectedOut = Math.min(maxTokens, audioSeconds > 0 ? Math.ceil(audioSeconds * 8) + 200 : 600);
  const estimate = listCostUsd(model, inTokens, expectedOut) * 1.5 + 0.0001;
  return Math.max(estimate, 0.000001);
}
