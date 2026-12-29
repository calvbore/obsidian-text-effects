export type EffectUnit = "phrase" | "word" | "grapheme";

export interface EffectTiming {
  duration: number;
  stagger?: number;
  delay?: number;
}

export interface EffectDefinition {
  id: string;
  name: string;
  description: string;
  unit: EffectUnit;
  timing: EffectTiming;
  /** Number of decorative slots generated inside each unit. */
  decorations?: number;
  css: string;
}

export interface CustomEffectRecord extends EffectDefinition {
  enabled: boolean;
}

export type RepeatMode = "once" | "loop";
export type AcrossMode = "together" | "after";

export interface PlaybackSettings {
  repeat: RepeatMode;
  loopIntervalMs: number;
  across: AcrossMode;
  gapMs: number;
}

export const DEFAULT_PLAYBACK_SETTINGS: PlaybackSettings = {
  repeat: "once",
  loopIntervalMs: 2000,
  across: "together",
  gapMs: 250,
};

export const BUILTIN_IDS = [
  "big",
  "small",
  "shake",
  "nod",
  "explode",
  "ripple",
  "bloom",
  "jitter",
] as const;

export type BuiltinId = (typeof BUILTIN_IDS)[number];

export const NATIVE_HIGHLIGHT_COLORS = ["🔴", "🟠", "🟡", "🟢", "🔵", "🟣"] as const;
export const NATIVE_HIGHLIGHT_COLOR_NAMES = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
] as const;

export const EFFECT_ID_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
export const EFFECT_TOKEN_PATTERN = /^\{([a-z][a-z0-9-]{0,39})\}/;
export const MAX_CSS_LENGTH = 100_000;
export const MAX_UNITS = 400;

export interface EffectBundle {
  format: "text-effect";
  version: 1;
  effect: Omit<EffectDefinition, "css">;
  css: string;
}

export interface EffectLibraryBundle {
  format: "text-effect-library";
  version: 1;
  effects: Array<Pick<EffectBundle, "effect" | "css">>;
}

export type ImportBundle = EffectBundle | EffectLibraryBundle;

export interface PluginData {
  settings: PlaybackSettings;
  customEffects: Record<string, CustomEffectRecord>;
}

export function normalizePlaybackSettings(input: unknown): PlaybackSettings {
  const value = (input && typeof input === "object" ? input : {}) as Partial<PlaybackSettings>;
  return {
    repeat: value.repeat === "loop" ? "loop" : "once",
    loopIntervalMs: clampNumber(value.loopIntervalMs, 0, 10 * 60_000, DEFAULT_PLAYBACK_SETTINGS.loopIntervalMs),
    across: value.across === "after" ? "after" : "together",
    gapMs: clampNumber(value.gapMs, 0, 60_000, DEFAULT_PLAYBACK_SETTINGS.gapMs),
  };
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function isBuiltinId(id: string): id is BuiltinId {
  return (BUILTIN_IDS as readonly string[]).includes(id);
}
