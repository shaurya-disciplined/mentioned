export interface WavInfo {
  filePath: string;
  audioFormat: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  durationMs: number;
  durationSec: number;
  sampleCount: number;
  peakAmplitude: number;
  rmsAmplitude: number;
  isSilent: boolean;
}

export function parseWavInfo(filePath: string): WavInfo;
export function wavLimitProblems(info: WavInfo): string[];
export function synthesizeAudioIfNeeded(force?: boolean): void;
export function verifyAllAudio(): Array<{
  id: string;
  language: string;
  voice: string;
  durationSec: number;
  peakAmplitude: number;
  rmsAmplitude: number;
}>;
