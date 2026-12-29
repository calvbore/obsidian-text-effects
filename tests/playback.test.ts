import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaybackCoordinator, type PlaybackEnvironment } from "../src/core/playback";
import { DEFAULT_PLAYBACK_SETTINGS, type PlaybackSettings } from "../src/core/types";
import { effectRoot, makeDefinition } from "./helpers";

function settings(overrides: Partial<PlaybackSettings> = {}): PlaybackSettings {
  return { ...DEFAULT_PLAYBACK_SETTINGS, loopIntervalMs: 1000, gapMs: 200, ...overrides };
}

function env(initial: { reduced?: boolean; hidden?: boolean } = {}) {
  let reduced = initial.reduced ?? false;
  let hidden = initial.hidden ?? false;
  let listener: (() => void) | null = null;
  const environment: PlaybackEnvironment = {
    reducedMotion: () => reduced,
    hidden: () => hidden,
    listen: (onChange) => {
      listener = onChange;
      return () => {
        listener = null;
      };
    },
  };
  return {
    environment,
    setReduced(value: boolean) {
      reduced = value;
      listener?.();
    },
    setHidden(value: boolean) {
      hidden = value;
      listener?.();
    },
  };
}

function register(coordinator: PlaybackCoordinator, id: string, order: number, root = effectRoot("Hello"), duration = 100) {
  const definition = makeDefinition({ id, timing: { duration, stagger: 0, delay: 0 } });
  return coordinator.register({ order, definition, getRoots: () => [root] });
}

describe("PlaybackCoordinator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("plays independent effects together once and only replays on request", () => {
    const c = new PlaybackCoordinator(settings());
    const a = effectRoot("A");
    const b = effectRoot("B");
    register(c, "a", 0, a);
    register(c, "b", 1, b);
    c.replayVisible();
    expect(a.hasAttribute("data-playing")).toBe(false);

    // Handles need visibility; re-register with handles captured.
    c.destroy();
    const c2 = new PlaybackCoordinator(settings());
    const ha = register(c2, "a", 0, a);
    const hb = register(c2, "b", 1, b);
    ha.setVisible(true);
    hb.setVisible(true);
    expect(a.getAttribute("data-playing")).toBe("true");
    expect(b.getAttribute("data-playing")).toBe("true");

    vi.advanceTimersByTime(132);
    expect(a.hasAttribute("data-playing")).toBe(false);
    expect(b.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(a.hasAttribute("data-playing")).toBe(false);

    c2.replayVisible();
    expect(a.getAttribute("data-playing")).toBe("true");
    expect(b.getAttribute("data-playing")).toBe("true");
    c2.destroy();
  });

  it("loops independently after the configured interval", () => {
    const c = new PlaybackCoordinator(settings({ repeat: "loop", loopIntervalMs: 500 }));
    const root = effectRoot("Hello");
    const handle = register(c, "a", 0, root);
    handle.setVisible(true);
    expect(root.getAttribute("data-playing")).toBe("true");
    vi.advanceTimersByTime(132);
    expect(root.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(499);
    expect(root.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(root.getAttribute("data-playing")).toBe("true");
    c.destroy();
  });

  it("queues separate effects in order with a gap and completes sequential once mode", () => {
    const c = new PlaybackCoordinator(settings({ across: "after", gapMs: 200 }));
    const first = effectRoot("First");
    const second = effectRoot("Second");
    const hSecond = register(c, "second", 20, second);
    const hFirst = register(c, "first", 10, first);
    hFirst.setVisible(true);
    hSecond.setVisible(true);

    expect(first.getAttribute("data-playing")).toBe("true");
    expect(second.hasAttribute("data-playing")).toBe(false);

    vi.advanceTimersByTime(132);
    expect(first.hasAttribute("data-playing")).toBe(false);
    expect(second.hasAttribute("data-playing")).toBe(false); // gap running

    vi.advanceTimersByTime(199);
    expect(second.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(second.getAttribute("data-playing")).toBe("true");

    vi.advanceTimersByTime(132);
    expect(second.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(first.hasAttribute("data-playing")).toBe(false);
    c.destroy();
  });

  it("skips an effect that leaves before its turn and plays it on re-entry", () => {
    const c = new PlaybackCoordinator(settings({ across: "after", gapMs: 100 }));
    const first = effectRoot("First");
    const second = effectRoot("Second");
    const hFirst = register(c, "first", 10, first);
    const hSecond = register(c, "second", 20, second);
    hFirst.setVisible(true);
    hSecond.setVisible(true);
    hSecond.setVisible(false);
    vi.advanceTimersByTime(132 + 100);
    expect(second.hasAttribute("data-playing")).toBe(false);
    hSecond.setVisible(true);
    expect(second.getAttribute("data-playing")).toBe("true");
    c.destroy();
  });

  it("loops the whole sequential cycle only after the queue drains", () => {
    const c = new PlaybackCoordinator(settings({ repeat: "loop", across: "after", gapMs: 100, loopIntervalMs: 500 }));
    const first = effectRoot("First");
    const second = effectRoot("Second");
    const hFirst = register(c, "first", 10, first);
    const hSecond = register(c, "second", 20, second);
    hFirst.setVisible(true);
    hSecond.setVisible(true);

    vi.advanceTimersByTime(132); // first done
    vi.advanceTimersByTime(100); // gap
    expect(second.getAttribute("data-playing")).toBe("true");
    vi.advanceTimersByTime(132); // second done, loop wait starts
    expect(first.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(499);
    expect(first.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(first.getAttribute("data-playing")).toBe("true");
    c.destroy();
  });

  it("cancels the current effect when it becomes hidden or is destroyed", () => {
    const c = new PlaybackCoordinator(settings({ across: "after", gapMs: 100 }));
    const first = effectRoot("First");
    const second = effectRoot("Second");
    const hFirst = register(c, "first", 10, first);
    const hSecond = register(c, "second", 20, second);
    hFirst.setVisible(true);
    hSecond.setVisible(true);
    expect(first.getAttribute("data-playing")).toBe("true");
    hFirst.setVisible(false);
    expect(first.hasAttribute("data-playing")).toBe(false);
    vi.advanceTimersByTime(100);
    expect(second.getAttribute("data-playing")).toBe("true");
    hSecond.destroy();
    expect(second.hasAttribute("data-playing")).toBe(false);
    c.destroy();
  });

  it("disables playback for reduced motion and pauses while hidden", () => {
    const e = env({ reduced: true });
    const c = new PlaybackCoordinator(settings(), e.environment);
    const root = effectRoot("Hello");
    const handle = register(c, "a", 0, root);
    handle.setVisible(true);
    expect(root.hasAttribute("data-playing")).toBe(false);

    e.setReduced(false);
    expect(root.getAttribute("data-playing")).toBe("true");
    e.setHidden(true);
    expect(root.hasAttribute("data-playing")).toBe(false);
    e.setHidden(false);
    expect(root.getAttribute("data-playing")).toBe("true");
    c.destroy();
  });

  it("resets and reschedules when settings change", () => {
    const c = new PlaybackCoordinator(settings({ across: "together" }));
    const first = effectRoot("First");
    const second = effectRoot("Second");
    register(c, "first", 10, first).setVisible(true);
    register(c, "second", 20, second).setVisible(true);
    expect(first.getAttribute("data-playing")).toBe("true");
    expect(second.getAttribute("data-playing")).toBe("true");
    c.setSettings(settings({ across: "after", gapMs: 50 }));
    expect(first.getAttribute("data-playing")).toBe("true");
    expect(second.hasAttribute("data-playing")).toBe(false);
    c.destroy();
  });
});
