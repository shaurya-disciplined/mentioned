interface AudioWorkletProcessorPort {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
}

declare class AudioWorkletProcessor {
  readonly port: AudioWorkletProcessorPort;
  constructor();
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

declare function registerProcessor(name: string, ctor: typeof AudioWorkletProcessor): void;

const BATCH_SAMPLES = 1024;

class MentionedPcmCaptureProcessor extends AudioWorkletProcessor {
  private buffer = new Float32Array(BATCH_SAMPLES);
  private filled = 0;
  private paused = false;
  private stopped = false;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as { type?: string } | null;
      const type = data?.type;
      if (type === "pause") {
        this.flush();
        this.paused = true;
        this.port.postMessage({ type: "paused" });
      } else if (type === "resume") {
        this.paused = false;
      } else if (type === "flush") {
        this.flush();
        this.port.postMessage({ type: "flushed" });
      } else if (type === "stop") {
        this.flush();
        this.stopped = true;
        this.port.postMessage({ type: "flushed" });
      }
    };
  }

  override process(inputs: Float32Array[][]): boolean {
    if (this.stopped) return false;
    if (this.paused) return true;

    const inputChannels = inputs[0];
    if (!inputChannels || inputChannels.length === 0) return true;

    const firstChannel = inputChannels[0];
    if (!firstChannel || firstChannel.length === 0) return true;

    const frameCount = firstChannel.length;
    const channelCount = inputChannels.length;

    for (let i = 0; i < frameCount; i += 1) {
      let sample = firstChannel[i] ?? 0;
      if (channelCount > 1) {
        let sum = sample;
        for (let ch = 1; ch < channelCount; ch += 1) {
          sum += inputChannels[ch]?.[i] ?? 0;
        }
        sample = sum / channelCount;
      }
      this.buffer[this.filled] = sample;
      this.filled += 1;
      if (this.filled >= BATCH_SAMPLES) {
        this.emit(this.buffer);
        this.buffer = new Float32Array(BATCH_SAMPLES);
        this.filled = 0;
      }
    }

    return true;
  }

  private flush(): void {
    if (this.filled === 0) return;
    const partial = this.buffer.slice(0, this.filled);
    this.filled = 0;
    this.emit(partial);
  }

  private emit(samples: Float32Array): void {
    this.port.postMessage(
      { type: "pcm", buffer: samples.buffer },
      [samples.buffer],
    );
  }
}

registerProcessor("mentioned-pcm-capture", MentionedPcmCaptureProcessor);
