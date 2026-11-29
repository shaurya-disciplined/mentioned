export interface HarnessAsset {
  body: Buffer;
  contentType: string;
}

export interface HarnessServerHandle {
  url: string;
  baseUrl: string;
  close(): Promise<void>;
}

export function buildAudioHarness(basePath?: string): Promise<Map<string, HarnessAsset>>;

export function startHarnessServer(
  targetOrigin: string,
  options?: { csp?: string; permissions?: string },
): Promise<HarnessServerHandle>;
