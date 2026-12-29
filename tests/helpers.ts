import type { EffectDefinition } from "../src/core/types";
import { BUILTIN_EFFECT_MAP } from "../src/effects/builtin";

export function makeDefinition(overrides: Partial<EffectDefinition> & { id: string }): EffectDefinition {
  return {
    name: overrides.id,
    description: "",
    unit: "phrase",
    timing: { duration: 100, stagger: 0, delay: 0 },
    decorations: 0,
    css: `.te-effect[data-playing="true"] .te-unit { opacity: 1; }`,
    ...overrides,
  };
}

export function effectDefinition(id: string): EffectDefinition {
  return BUILTIN_EFFECT_MAP.get(id) ?? makeDefinition({ id });
}

export function effectRoot(text: string): HTMLElement {
  const mark = document.createElement("mark");
  mark.textContent = text;
  document.body.appendChild(mark);
  return mark;
}
