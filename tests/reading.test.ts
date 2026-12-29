import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaybackCoordinator } from "../src/core/playback";
import { BUILTIN_EFFECT_MAP } from "../src/effects/builtin";
import { registerReadingEffects, type ReadingBinding } from "../src/obsidian/reading";

class ImmediateIntersectionObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  disconnect(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  root = null;
  rootMargin = "";
  thresholds = [];
}

function fakePlugin() {
  const coordinator = new PlaybackCoordinator(
    { repeat: "once", loopIntervalMs: 2000, across: "together", gapMs: 250 },
    { reducedMotion: () => false, hidden: () => false, listen: () => () => {} },
  );
  const readingBindings = new Set<ReadingBinding>();
  let order = 0;
  return {
    coordinator,
    readingBindings,
    getEnabledEffects: () => BUILTIN_EFFECT_MAP,
    getReadingCoordinator: () => coordinator,
    nextReadingOrder: () => ++order,
  };
}

describe("registerReadingEffects", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IntersectionObserver", ImmediateIntersectionObserver);
    document.body.innerHTML = "";
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("prepares effect-only and coloured highlights and restores them on cleanup", () => {
    const section = document.createElement("div");
    section.innerHTML =
      '<div class="markdown-preview-view"><p><mark>{shake}Watch out!</mark></p><p><mark data-highlight="yellow">{big}Hello world</mark></p></div>';
    document.body.append(section);
    const plugin = fakePlugin();
    registerReadingEffects(plugin as never, section);

    const marks = Array.from(section.querySelectorAll("mark"));
    expect(marks).toHaveLength(2);
    const plain = marks[0]!;
    const colored = marks[1]!;
    expect(plain.textContent).toBe("Watch out!");
    expect(plain.classList.contains("te-effect-only")).toBe(true);
    expect(plain.querySelectorAll(".te-unit")).toHaveLength(2);
    expect(colored.textContent).toBe("Hello world");
    expect(colored.classList.contains("te-effect")).toBe(true);
    expect(colored.classList.contains("te-effect-only")).toBe(false);
    expect(colored.getAttribute("data-highlight")).toBe("yellow");
    expect(plugin.readingBindings.size).toBe(2);

    for (const binding of [...plugin.readingBindings]) binding.cleanup();
    expect(plain.textContent).toBe("{shake}Watch out!");
    expect(colored.textContent).toBe("{big}Hello world");
    expect(plain.querySelector(".te-unit")).toBeNull();
    plugin.coordinator.destroy();
  });

  it("leaves unknown tokens and code untouched", () => {
    const section = document.createElement("div");
    section.innerHTML =
      '<div class="markdown-preview-view"><p><mark>{unknown}Text</mark></p><pre><code>=={shake}Code==</code></pre></div>';
    document.body.append(section);
    const plugin = fakePlugin();
    registerReadingEffects(plugin as never, section);
    expect(section.querySelector("mark")?.classList.contains("te-effect")).toBe(false);
    expect(section.textContent).toContain("{unknown}Text");
    expect(section.textContent).toContain("=={shake}Code==");
    expect(plugin.readingBindings.size).toBe(0);
    plugin.coordinator.destroy();
  });
});
