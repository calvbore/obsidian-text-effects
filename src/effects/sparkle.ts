import type { EffectDefinition } from "../core/types";

export const SPARKLE_CSS = `@keyframes te-sparkle-pop {
  0%, 100% {
    opacity: 0;
    transform: translate(var(--te-sx), var(--te-sy)) rotate(var(--te-srot)) scale(0.2);
  }
  32% {
    opacity: 1;
    transform: translate(var(--te-sx), var(--te-sy)) rotate(var(--te-srot)) scale(var(--te-sscale));
  }
  68% {
    opacity: 0.9;
    transform: translate(calc(var(--te-sx) * 1.12), calc(var(--te-sy) * 1.12)) rotate(calc(var(--te-srot) + 24deg)) scale(calc(var(--te-sscale) * 0.85));
  }
}

.te-effect[data-effect="sparkle"][data-playing="true"] .te-decoration::before {
  content: "✦";
  position: absolute;
  left: 0;
  top: -0.2em;
  line-height: 1;
  font-size: 0.7em;
  color: currentColor;
  text-shadow: 0 0 0.45em currentColor;
  animation: te-sparkle-pop var(--te-duration) ease-out both;
  animation-delay: calc(var(--te-delay) + var(--te-index) * var(--te-stagger) + var(--te-sdelay));
}`;

export const SPARKLE_EFFECT: EffectDefinition = {
  id: "sparkle",
  name: "Sparkle",
  description: "Small decorative sparkles twinkle around each word.",
  unit: "word",
  timing: { duration: 900, stagger: 140, delay: 0 },
  decorations: 2,
  css: SPARKLE_CSS,
};
