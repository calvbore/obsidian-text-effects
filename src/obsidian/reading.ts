import { prepareElementEffect } from "../core/dom";
import { EFFECT_TOKEN_PATTERN, NATIVE_HIGHLIGHT_COLOR_NAMES } from "../core/types";
import type { PreparedEffect } from "../core/dom";
import type { EffectHandle } from "../core/playback";
import type TextEffectsPlugin from "./main";

export interface ReadingBinding {
  cleanup(): void;
}

export function findLeadingEffectToken(text: string, definitions: Map<string, { id: string }>): string | null {
  const match = EFFECT_TOKEN_PATTERN.exec(text);
  if (!match) return null;
  const id = match[1] ?? "";
  return definitions.has(id) ? match[0] : null;
}

/** Reading-view adapter. Prepared marks restore their original DOM when the plugin unloads. */
export function registerReadingEffects(plugin: TextEffectsPlugin, el: HTMLElement): void {
  const definitions = plugin.getEnabledEffects();
  if (definitions.size === 0) return;

  const marks = Array.from(el.querySelectorAll("mark"));
  for (const mark of marks) {
    if (mark.classList.contains("te-effect")) continue;
    const token = findLeadingEffectToken(mark.textContent ?? "", definitions);
    if (!token) continue;
    const id = token.slice(1, -1);
    const definition = definitions.get(id);
    if (!definition) continue;

    const highlightColor = mark.getAttribute("data-highlight");
    const colored = highlightColor !== null && (NATIVE_HIGHLIGHT_COLOR_NAMES as readonly string[]).includes(highlightColor);
    let prepared: PreparedEffect;
    try {
      prepared = prepareElementEffect(mark, definition, { tokenLength: token.length, colored });
    } catch (error) {
      console.error("Text Effects: failed to prepare reading element", error);
      continue;
    }

    const container = mark.closest(".markdown-preview-view, .markdown-preview-sizer, .markdown-embed") ?? el.parentElement ?? el;
    const coordinator = plugin.getReadingCoordinator(container);
    const handle: EffectHandle = coordinator.register({
      order: plugin.nextReadingOrder(container),
      definition,
      getRoots: () => [mark],
    });

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        handle.setVisible(visible);
      },
      { threshold: 0.05 },
    );
    observer.observe(mark);

    let cleaned = false;
    const binding: ReadingBinding = {
      cleanup() {
        if (cleaned) return;
        cleaned = true;
        observer.disconnect();
        handle.destroy();
        prepared.cleanup();
        plugin.readingBindings.delete(binding);
      },
    };
    plugin.readingBindings.add(binding);
  }
}
