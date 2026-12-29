import { prepareElementEffect, type PreparedEffect } from "../src/core/dom";
import { PlaybackCoordinator, type EffectHandle } from "../src/core/playback";
import { normalizePlaybackSettings, type EffectDefinition, type PlaybackSettings } from "../src/core/types";
import { BUILTIN_EFFECTS } from "../src/effects/builtin";
import { SPARKLE_EFFECT } from "../src/effects/sparkle";

interface Group {
  coordinator: PlaybackCoordinator;
  handles: EffectHandle[];
  cleanups: PreparedEffect[];
}

const rootCandidate = document.querySelector<HTMLElement>("#demo-root");
if (!rootCandidate) throw new Error("Demo root missing");
const root: HTMLElement = rootCandidate;

const repeatEl = document.querySelector<HTMLInputElement>("#repeat")!;
const intervalEl = document.querySelector<HTMLInputElement>("#interval")!;
const acrossEl = document.querySelector<HTMLSelectElement>("#across")!;
const gapEl = document.querySelector<HTMLInputElement>("#gap")!;

function readSettings(): PlaybackSettings {
  const interval = Number(intervalEl.value);
  const gap = Number(gapEl.value);
  return normalizePlaybackSettings({
    repeat: repeatEl.checked ? "loop" : "once",
    loopIntervalMs: (Number.isFinite(interval) ? interval : 2) * 1000,
    across: acrossEl.value === "after" ? "after" : "together",
    gapMs: (Number.isFinite(gap) ? gap : 0.25) * 1000,
  });
}

let groups: Group[] = [];

function mountGroup(heading: string, note: string, definitions: EffectDefinition[]): void {
  const section = document.createElement("section");
  const head = document.createElement("div");
  head.className = "group-head";
  const title = document.createElement("h2");
  title.textContent = heading;
  const description = document.createElement("p");
  description.textContent = note;
  head.append(title, description);
  const replay = document.createElement("button");
  replay.className = "replay";
  replay.type = "button";
  replay.textContent = "Replay group";
  head.append(replay);

  const cards = document.createElement("div");
  cards.className = "cards";
  const coordinator = new PlaybackCoordinator(readSettings());
  const group: Group = { coordinator, handles: [], cleanups: [] };

  definitions.forEach((definition, index) => {
    const card = document.createElement("article");
    card.className = "card";
    const name = document.createElement("h3");
    name.textContent = definition.name;
    const desc = document.createElement("p");
    desc.textContent = `${definition.description} (${definition.unit} · ${definition.timing.duration} ms)`;
    const target = document.createElement("span");
    target.className = "demo-target";
    target.textContent = definition.id === "sparkle" ? "Make it sparkle" : "Watch out!";
    card.append(name, desc, target);
    cards.append(card);

    const prepared = prepareElementEffect(target, definition, { colored: false });
    const handle = coordinator.register({
      order: index,
      definition,
      getRoots: () => [target],
    });
    handle.setVisible(true);
    group.handles.push(handle);
    group.cleanups.push(prepared);
  });

  replay.addEventListener("click", () => coordinator.replayVisible());
  section.append(head, cards);
  root.append(section);
  groups.push(group);
}

function rebuild(): void {
  for (const group of groups) {
    for (const handle of group.handles) handle.destroy();
    group.coordinator.destroy();
    for (const cleanup of group.cleanups) cleanup.cleanup();
  }
  groups = [];
  root.replaceChildren();
  mountGroup("All built-in effects", "Same pane: together plays independently, one-after-another queues in card order.", BUILTIN_EFFECTS);
  mountGroup("Custom effect pack", "A portable custom pack using decorative slots, without any Obsidian code.", [SPARKLE_EFFECT]);
}

for (const control of [repeatEl, intervalEl, acrossEl, gapEl]) {
  control.addEventListener("change", () => {
    const settings = readSettings();
    for (const group of groups) group.coordinator.setSettings(settings);
  });
}

rebuild();
