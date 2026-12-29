import type { EffectDefinition } from "../core/types";

/** Creates a valid starter effect with keyframes namespaced to its chosen ID. */
export function createNewEffectTemplate(id: string): EffectDefinition {
  return {
    id,
    name: "Custom effect",
    description: "A gentle lift and settle.",
    unit: "word",
    timing: { duration: 700, stagger: 60, delay: 0 },
    decorations: 0,
    css: `@keyframes te-${id}-lift {
  0%, 100% { transform: translateY(0) scale(1); }
  40% { transform: translateY(-0.25em) scale(1.08); }
}

.te-effect[data-effect="${id}"][data-playing="true"] .te-unit {
  animation: te-${id}-lift var(--te-duration) ease-out both;
  animation-delay: calc(var(--te-delay) + var(--te-index) * var(--te-stagger));
}`,
  };
}
