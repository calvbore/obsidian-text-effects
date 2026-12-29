import type { EffectDefinition, EffectUnit } from "./types";

export interface TextPiece {
  text: string;
  unit: boolean;
}

const UNSAFE_GRAPHEME_SPLIT =
  /[\u0600-\u06ff\u0700-\u074f\u0750-\u077f\u0780-\u07ff\u08a0-\u08ff\u0900-\u0dff\u0e00-\u0e7f\u0e80-\u0eff\u0f00-\u0fff\u1000-\u109f\u1780-\u17ff\u1800-\u18af\ufb50-\ufdff\ufe70-\ufeff]/u;

/** Scripts with joining or complex shaping are animated by word instead of by grapheme. */
export function isGraphemeSafe(text: string): boolean {
  return !UNSAFE_GRAPHEME_SPLIT.test(text);
}

function splitWords(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    const atEnd = i === text.length;
    const isSpace = !atEnd && /\s/u.test(text[i] ?? "");
    if (!atEnd && !isSpace) continue;
    if (i > start) pieces.push({ text: text.slice(start, i), unit: true });
    if (isSpace) {
      let end = i + 1;
      while (end < text.length && /\s/u.test(text[end] ?? "")) end++;
      pieces.push({ text: text.slice(i, end), unit: false });
      i = end - 1;
    }
    start = i + 1;
  }
  return pieces;
}

function splitGraphemes(text: string): TextPiece[] {
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: string }) => { segment(input: string): Iterable<{ segment: string }> } }).Segmenter;
  const pieces: TextPiece[] = [];
  const segments = Segmenter
    ? Array.from(new Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment)
    : Array.from(text);
  for (const segment of segments) {
    pieces.push({ text: segment, unit: !/^\s+$/u.test(segment) });
  }
  return pieces;
}

export function splitForUnit(text: string, unit: EffectUnit, wordFallback = false): TextPiece[] {
  if (!text) return [];
  if (unit === "grapheme" && !wordFallback) return splitGraphemes(text);
  return splitWords(text);
}

export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed || 0x9e3779b9;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function n(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

export function rootTimingVars(definition: EffectDefinition, unitCount: number): Record<string, string> {
  const phrase = definition.unit === "phrase";
  return {
    "--te-duration": `${definition.timing.duration}ms`,
    "--te-delay": `${definition.timing.delay ?? 0}ms`,
    "--te-stagger": `${phrase ? 0 : definition.timing.stagger ?? 0}ms`,
    "--te-unit-count": String(unitCount),
  };
}

export function unitVars(definition: EffectDefinition, index: number, count: number): Record<string, string> {
  const random = seededRandom(hashString(`${definition.id}:unit:${index}`));
  const x = (random() * 2 - 1) * 1.1 + (count > 1 ? (index / (count - 1)) * 2 - 1 : 0) * 0.35;
  const y = (random() * 2 - 1) * 1.25;
  const rotation = (random() * 2 - 1) * 28;
  return {
    "--te-index": String(definition.unit === "phrase" ? 0 : index),
    "--te-count": String(definition.unit === "phrase" ? 1 : count),
    "--te-x": n(x),
    "--te-y": n(y),
    "--te-rot": n(rotation, 2),
    "--te-seed": n(random()),
  };
}

export function decorationVars(definition: EffectDefinition, index: number, slot: number): Record<string, string> {
  const random = seededRandom(hashString(`${definition.id}:decoration:${index}:${slot}`));
  const sx = (random() * 2 - 1) * 0.65;
  const sy = -0.2 - random() * 0.8;
  const rotation = (random() * 2 - 1) * 45;
  const scale = 0.65 + random() * 0.65;
  const delay = Math.round(random() * 420);
  return {
    "--te-sx": `${n(sx)}em`,
    "--te-sy": `${n(sy)}em`,
    "--te-srot": `${n(rotation, 1)}deg`,
    "--te-sscale": n(scale),
    "--te-sdelay": `${delay}ms`,
  };
}

export function varsToStyle(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([key, value]) => `${key}:${value}`)
    .join(";");
}

export function applyVars(element: HTMLElement | SVGElement, vars: Record<string, string>): void {
  for (const [key, value] of Object.entries(vars)) element.style.setProperty(key, value);
}
