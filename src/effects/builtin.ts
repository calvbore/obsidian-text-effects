import bigCss from "./packs/big.css?raw";
import smallCss from "./packs/small.css?raw";
import shakeCss from "./packs/shake.css?raw";
import nodCss from "./packs/nod.css?raw";
import explodeCss from "./packs/explode.css?raw";
import rippleCss from "./packs/ripple.css?raw";
import bloomCss from "./packs/bloom.css?raw";
import jitterCss from "./packs/jitter.css?raw";
import type { EffectDefinition } from "../core/types";

export const BUILTIN_EFFECTS: EffectDefinition[] = [
  {
    id: "big",
    name: "Big",
    description: "Briefly swells larger, then settles.",
    unit: "phrase",
    timing: { duration: 650, stagger: 0, delay: 0 },
    decorations: 0,
    css: bigCss,
  },
  {
    id: "small",
    name: "Small",
    description: "Briefly shrinks, then settles.",
    unit: "phrase",
    timing: { duration: 650, stagger: 0, delay: 0 },
    decorations: 0,
    css: smallCss,
  },
  {
    id: "shake",
    name: "Shake",
    description: "A quick horizontal shake for emphasis.",
    unit: "phrase",
    timing: { duration: 700, stagger: 0, delay: 0 },
    decorations: 0,
    css: shakeCss,
  },
  {
    id: "nod",
    name: "Nod",
    description: "A vertical nod, as if agreeing.",
    unit: "phrase",
    timing: { duration: 750, stagger: 0, delay: 0 },
    decorations: 0,
    css: nodCss,
  },
  {
    id: "explode",
    name: "Explode",
    description: "Letters push outward and return to place.",
    unit: "grapheme",
    timing: { duration: 900, stagger: 34, delay: 0 },
    decorations: 0,
    css: explodeCss,
  },
  {
    id: "ripple",
    name: "Ripple",
    description: "A wave travels through the letters.",
    unit: "grapheme",
    timing: { duration: 800, stagger: 38, delay: 0 },
    decorations: 0,
    css: rippleCss,
  },
  {
    id: "bloom",
    name: "Bloom",
    description: "Letters enlarge in sequence like a bloom.",
    unit: "grapheme",
    timing: { duration: 900, stagger: 45, delay: 0 },
    decorations: 0,
    css: bloomCss,
  },
  {
    id: "jitter",
    name: "Jitter",
    description: "Small, quick movement in several directions.",
    unit: "phrase",
    timing: { duration: 700, stagger: 0, delay: 0 },
    decorations: 0,
    css: jitterCss,
  },
];

export const BUILTIN_EFFECT_MAP = new Map(BUILTIN_EFFECTS.map((effect) => [effect.id, effect]));
