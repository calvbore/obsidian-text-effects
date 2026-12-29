import { prepareElementEffect, type PreparedEffect } from "./dom";
import { PlaybackCoordinator, type PlaybackEnvironment } from "./playback";
import { DEFAULT_PLAYBACK_SETTINGS, type EffectDefinition, type PlaybackSettings } from "./types";

export interface MountedEffectOptions {
  text?: string;
  settings?: PlaybackSettings;
  env?: PlaybackEnvironment;
}

export interface MountedEffect {
  coordinator: PlaybackCoordinator;
  prepared: PreparedEffect;
  replay(): void;
  destroy(): void;
}

/** Standalone mount used by previews and the browser demo. Obsidian uses its own adapters. */
export function mountEffect(host: HTMLElement, definition: EffectDefinition, options: MountedEffectOptions = {}): MountedEffect {
  if (options.text !== undefined) host.textContent = options.text;
  const prepared = prepareElementEffect(host, definition, { colored: false });
  const coordinator = new PlaybackCoordinator(options.settings ?? DEFAULT_PLAYBACK_SETTINGS, options.env);
  const handle = coordinator.register({
    id: "mounted",
    order: 0,
    definition,
    getRoots: () => [host],
  });
  handle.setVisible(true);
  return {
    coordinator,
    prepared,
    replay: () => coordinator.replayVisible(),
    destroy: () => {
      handle.destroy();
      coordinator.destroy();
      prepared.cleanup();
    },
  };
}
