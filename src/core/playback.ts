import {
  DEFAULT_PLAYBACK_SETTINGS,
  normalizePlaybackSettings,
  type EffectDefinition,
  type PlaybackSettings,
} from "./types";

export interface PlaybackEnvironment {
  reducedMotion?: () => boolean;
  hidden?: () => boolean;
  listen?: (onChange: () => void) => () => void;
}

export interface RegisterEffectOptions {
  id?: string;
  order: number;
  definition: EffectDefinition;
  getRoots: () => Element[];
}

export interface EffectHandle {
  readonly id: string;
  setVisible(visible: boolean): void;
  replay(): void;
  destroy(): void;
}

type TimerId = ReturnType<typeof setTimeout>;
type SeqPhase = "idle" | "playing" | "gap" | "loopWait";

interface ActiveRun {
  cancel(): void;
}

interface Entry {
  id: string;
  sequence: number;
  order: number;
  definition: EffectDefinition;
  getRoots: () => Element[];
  visible: boolean;
  destroyed: boolean;
  completed: boolean;
  inCycle: boolean;
  active: ActiveRun | null;
  waitTimer: TimerId | null;
}

function defaultListen(onChange: () => void): () => void {
  const cleanups: Array<() => void> = [];
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    media.addEventListener?.("change", onChange);
    cleanups.push(() => media.removeEventListener?.("change", onChange));
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onChange);
    cleanups.push(() => document.removeEventListener("visibilitychange", onChange));
  }
  return () => cleanups.forEach((cleanup) => cleanup());
}

function defaultReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function defaultHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

function safeRoots(entry: Entry): Element[] {
  try {
    return entry.getRoots().filter((root): root is Element => Boolean(root));
  } catch {
    return [];
  }
}

function startRun(entry: Entry, onDone: () => void): ActiveRun | null {
  const roots = safeRoots(entry);
  if (roots.length === 0) return null;

  const animations: Animation[] = [];
  for (const root of roots) root.setAttribute("data-playing", "true");

  for (const root of roots) {
    const element = root as Element & { getAnimations?: (options?: { subtree?: boolean }) => Animation[] };
    if (typeof element.getAnimations === "function") {
      try {
        animations.push(...element.getAnimations({ subtree: true }));
      } catch {
        // Fall back to manifest timing below.
      }
    }
  }

  const timing = entry.definition.timing;
  let count = 1;
  for (const root of roots) {
    const raw = root.getAttribute("data-te-count");
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(parsed) && parsed > count) count = parsed;
  }
  const effectiveStagger = entry.definition.unit === "phrase" ? 0 : timing.stagger ?? 0;
  let endTime = (timing.delay ?? 0) + timing.duration + effectiveStagger * Math.max(0, count - 1);
  for (const animation of animations) {
    try {
      const computedEnd = Number(animation.effect?.getComputedTiming().endTime);
      if (Number.isFinite(computedEnd)) endTime = Math.max(endTime, computedEnd);
    } catch {
      // Keep the manifest-derived end time.
    }
  }

  let finished = false;
  let timer: TimerId | null = null;

  const cleanup = () => {
    for (const animation of animations) {
      try {
        animation.cancel();
      } catch {
        // The animation may already be gone.
      }
    }
    for (const root of roots) root.removeAttribute("data-playing");
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    cleanup();
    onDone();
  };

  timer = setTimeout(finish, Math.max(0, endTime) + 32);

  return {
    cancel() {
      if (finished) return;
      finished = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      cleanup();
    },
  };
}

/**
 * Per-view playback scheduler shared by Reading view, Live Preview, the settings
 * previews, and the browser demo. It never inspects Obsidian types.
 */
export class PlaybackCoordinator {
  private settings: PlaybackSettings;
  private readonly entries = new Map<string, Entry>();
  private readonly reducedMotion: () => boolean;
  private readonly hidden: () => boolean;
  private readonly unsubscribe: () => void;
  private nextId = 1;
  private nextSequence = 1;
  private disposed = false;

  private seqPhase: SeqPhase = "idle";
  private seqCurrent: Entry | null = null;
  private seqTimer: TimerId | null = null;
  private seqCycle = new Set<string>();

  constructor(settings: PlaybackSettings = DEFAULT_PLAYBACK_SETTINGS, env: PlaybackEnvironment = {}) {
    this.settings = normalizePlaybackSettings(settings);
    this.reducedMotion = env.reducedMotion ?? defaultReducedMotion;
    this.hidden = env.hidden ?? defaultHidden;
    this.unsubscribe = (env.listen ?? defaultListen)(() => this.handleEnvironmentChange());
  }

  register(options: RegisterEffectOptions): EffectHandle {
    const id = options.id ?? `te-${this.nextId++}`;
    const entry: Entry = {
      id,
      sequence: this.nextSequence++,
      order: options.order,
      definition: options.definition,
      getRoots: options.getRoots,
      visible: false,
      destroyed: false,
      completed: false,
      inCycle: false,
      active: null,
      waitTimer: null,
    };
    this.entries.set(id, entry);

    return {
      id,
      setVisible: (visible: boolean) => this.setVisible(entry, visible),
      replay: () => this.replayVisible(),
      destroy: () => this.removeEntry(entry),
    };
  }

  setSettings(settings: PlaybackSettings): void {
    const normalized = normalizePlaybackSettings(settings);
    if (
      normalized.repeat === this.settings.repeat &&
      normalized.loopIntervalMs === this.settings.loopIntervalMs &&
      normalized.across === this.settings.across &&
      normalized.gapMs === this.settings.gapMs
    ) {
      return;
    }
    this.settings = normalized;
    this.resetAll();
    this.schedule();
  }

  replayVisible(): void {
    this.resetAll();
    this.schedule();
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resetAll();
    this.entries.clear();
    this.unsubscribe();
  }

  private blocked(): boolean {
    return this.disposed || this.hidden() || this.reducedMotion();
  }

  private handleEnvironmentChange(): void {
    this.resetAll();
    this.schedule();
  }

  private sortedEntries(): Entry[] {
    return [...this.entries.values()].sort((a, b) => a.order - b.order || a.sequence - b.sequence);
  }

  private setVisible(entry: Entry, visible: boolean): void {
    if (entry.destroyed || entry.visible === visible) {
      if (visible) this.schedule();
      return;
    }
    entry.visible = visible;

    if (this.settings.across === "together") {
      if (!visible) this.cancelEntry(entry);
    } else {
      if (!visible && this.seqCurrent === entry) {
        this.cancelSeqCurrent();
      }
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.blocked()) return;
    if (this.settings.across === "after") {
      this.seqSchedule();
      return;
    }
    for (const entry of this.sortedEntries()) this.scheduleTogetherEntry(entry);
  }

  private scheduleTogetherEntry(entry: Entry): void {
    if (entry.destroyed || !entry.visible || entry.active || entry.waitTimer) return;
    if (this.settings.repeat === "once" && entry.completed) return;

    const run = startRun(entry, () => {
      entry.active = null;
      if (entry.destroyed || this.disposed) return;
      if (this.settings.repeat === "once") {
        entry.completed = true;
        return;
      }
      entry.waitTimer = setTimeout(() => {
        entry.waitTimer = null;
        if (!this.blocked() && entry.visible && !entry.destroyed) this.scheduleTogetherEntry(entry);
      }, this.settings.loopIntervalMs);
    });
    if (run) entry.active = run;
  }

  private cancelEntry(entry: Entry): void {
    entry.active?.cancel();
    entry.active = null;
    if (entry.waitTimer !== null) {
      clearTimeout(entry.waitTimer);
      entry.waitTimer = null;
    }
  }

  private resetAll(): void {
    for (const entry of this.entries.values()) {
      this.cancelEntry(entry);
      entry.completed = false;
      entry.inCycle = false;
    }
    this.clearSeqTimer();
    this.seqCurrent?.active?.cancel();
    if (this.seqCurrent) this.seqCurrent.active = null;
    this.seqCurrent = null;
    this.seqPhase = "idle";
    this.seqCycle.clear();
  }

  private clearSeqTimer(): void {
    if (this.seqTimer !== null) clearTimeout(this.seqTimer);
    this.seqTimer = null;
  }

  private cancelSeqCurrent(): void {
    this.clearSeqTimer();
    if (this.seqCurrent) {
      this.seqCurrent.active?.cancel();
      this.seqCurrent.active = null;
    }
    this.seqCurrent = null;
    this.seqPhase = "idle";
  }

  private pickNextSeq(): Entry | null {
    for (const entry of this.sortedEntries()) {
      if (entry.destroyed || !entry.visible) continue;
      if (this.settings.repeat === "once" ? entry.completed : entry.inCycle) continue;
      if (safeRoots(entry).length === 0) continue;
      return entry;
    }
    return null;
  }

  private seqSchedule(): void {
    if (this.blocked() || this.settings.across !== "after") return;
    if (this.seqPhase === "playing" || this.seqPhase === "gap") return;

    if (this.seqPhase === "loopWait") {
      if (!this.pickNextSeq()) return;
      this.clearSeqTimer();
      this.seqPhase = "idle";
    }

    const next = this.pickNextSeq();
    if (next) {
      this.startSeq(next);
      return;
    }

    const visible = this.sortedEntries().filter((entry) => entry.visible && !entry.destroyed);
    const allPlayed = visible.length > 0 && visible.every((entry) => entry.inCycle);
    if (this.settings.repeat === "loop" && allPlayed) {
      this.seqPhase = "loopWait";
      this.seqTimer = setTimeout(() => {
        this.seqTimer = null;
        if (this.blocked() || this.disposed) return;
        this.seqPhase = "idle";
        this.seqCycle.clear();
        for (const entry of this.entries.values()) entry.inCycle = false;
        this.seqSchedule();
      }, this.settings.loopIntervalMs);
    } else {
      this.seqPhase = "idle";
    }
  }

  private startSeq(entry: Entry): void {
    const run = startRun(entry, () => this.finishSeq(entry));
    if (!run) return;
    entry.active = run;
    this.seqCurrent = entry;
    this.seqPhase = "playing";
  }

  private finishSeq(entry: Entry): void {
    if (this.disposed || this.seqCurrent !== entry) return;
    entry.active = null;
    this.seqCurrent = null;
    this.seqPhase = "idle";
    if (this.settings.repeat === "once") {
      entry.completed = true;
    } else {
      entry.inCycle = true;
      this.seqCycle.add(entry.id);
    }
    if (this.blocked()) return;

    if (this.pickNextSeq()) {
      this.seqPhase = "gap";
      this.seqTimer = setTimeout(() => {
        this.seqTimer = null;
        this.seqPhase = "idle";
        this.seqSchedule();
      }, this.settings.gapMs);
    } else {
      this.seqSchedule();
    }
  }

  private removeEntry(entry: Entry): void {
    if (entry.destroyed) return;
    if (this.seqCurrent === entry) {
      this.clearSeqTimer();
      entry.active?.cancel();
      entry.active = null;
      this.seqCurrent = null;
      this.seqPhase = "idle";
    } else {
      this.cancelEntry(entry);
    }
    entry.destroyed = true;
    entry.visible = false;
    this.entries.delete(entry.id);
    this.seqCycle.delete(entry.id);
    this.schedule();
  }
}
