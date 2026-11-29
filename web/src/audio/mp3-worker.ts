import { encodePcmToMp3 } from "./mp3-encoder";

export type Mp3WorkerRequest = {
  id: number;
  pcmBuffer: ArrayBuffer;
  sampleRate: number;
  kbps: number;
};

export type Mp3WorkerResponse =
  | { id: number; ok: true; mp3Buffer: ArrayBuffer }
  | { id: number; ok: false; message: string };

self.addEventListener("message", (event: MessageEvent<Mp3WorkerRequest>) => {
  const { id, pcmBuffer, sampleRate, kbps } = event.data;
  try {
    const samples = new Int16Array(pcmBuffer);
    const mp3Bytes = encodePcmToMp3(samples, sampleRate, kbps);
    const copy = new Uint8Array(mp3Bytes.byteLength);
    copy.set(mp3Bytes);
    const response: Mp3WorkerResponse = { id, ok: true, mp3Buffer: copy.buffer };
    (self as unknown as { postMessage(msg: unknown, transfer: Transferable[]): void }).postMessage(
      response,
      [copy.buffer],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "MP3 encoding failed";
    const response: Mp3WorkerResponse = { id, ok: false, message };
    (self as unknown as { postMessage(msg: unknown): void }).postMessage(response);
  }
});
