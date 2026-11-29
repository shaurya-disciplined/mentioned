import { useEffect, useState, useSyncExternalStore } from "react";
import { getAppStore } from "../store";
import {
  createAudioController,
  type AudioController,
  type AudioControllerOptions,
} from "./controller";
import type { AudioControllerState } from "./types";

export interface UseAudioControllerResult {
  state: AudioControllerState;
  controller: AudioController;
}

/**
 * Thin React hook wrapping `createAudioController`.
 * Safe under React StrictMode and releases every capture/worker/network resource on unmount.
 */
export function useAudioController(options: AudioControllerOptions = {}): UseAudioControllerResult {
  const [controller] = useState<AudioController>(() =>
    createAudioController({
      store: options.store ?? getAppStore(),
      ...options,
    }),
  );

  useEffect(() => {
    return () => {
      void controller.teardown();
    };
  }, [controller]);

  const state = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
    () => controller.getState(),
  );

  return { state, controller };
}
