import { MarkdownView, Plugin } from "obsidian";
import type { EditorView } from "@codemirror/view";
import {
  DEFAULT_PLAYBACK_SETTINGS,
  normalizePlaybackSettings,
  type CustomEffectRecord,
  type EffectDefinition,
  type PlaybackSettings,
  type PluginData,
} from "../core/types";
import { PlaybackCoordinator } from "../core/playback";
import { validateCustomRecord, rewriteEffectCssForNewId, toLibraryBundle } from "../core/validate";
import { BUILTIN_EFFECTS, BUILTIN_EFFECT_MAP } from "../effects/builtin";
import { registerReadingEffects, type ReadingBinding } from "./reading";
import { createLivePreviewExtension, refreshEffectsEffect } from "./livePreview";
import { TextEffectsSettingTab } from "./settings";
import { registerTextEffectCommands } from "./commands";

export interface CustomLibraryEntry {
  id: string;
  raw: CustomEffectRecord;
  definition?: EffectDefinition;
  error?: string;
  enabled: boolean;
}

export default class TextEffectsPlugin extends Plugin {
  data: PluginData = {
    settings: { ...DEFAULT_PLAYBACK_SETTINGS },
    customEffects: {},
  };

  private readonly validCustom = new Map<string, CustomEffectRecord>();
  private readonly customErrors = new Map<string, string>();
  private readonly customStyleEls = new Map<string, HTMLStyleElement>();
  private readonly coordinators = new Set<PlaybackCoordinator>();
  private readonly readingCoordinators = new WeakMap<Element, PlaybackCoordinator>();
  private readonly readingOrders = new WeakMap<Element, number>();
  private readonly editorCoordinators = new WeakMap<EditorView, PlaybackCoordinator>();
  readonly readingBindings = new Set<ReadingBinding>();
  private instanceCounter = 0;
  private settingsTab: TextEffectsSettingTab | null = null;

  async onload(): Promise<void> {
    await this.loadPluginData();
    this.registerMarkdownPostProcessor((el) => registerReadingEffects(this, el));
    this.registerEditorExtension(createLivePreviewExtension(this));
    this.settingsTab = new TextEffectsSettingTab(this.app, this);
    this.addSettingTab(this.settingsTab);
    registerTextEffectCommands(this);
    this.app.workspace.onLayoutReady(() => this.refreshViews());
  }

  onunload(): void {
    this.cleanupReadingBindings();
    for (const coordinator of [...this.coordinators]) coordinator.destroy();
    this.coordinators.clear();
    for (const style of this.customStyleEls.values()) style.remove();
    this.customStyleEls.clear();
  }

  private async loadPluginData(): Promise<void> {
    const raw = (await this.loadData()) as Partial<PluginData> | null;
    this.data = {
      settings: normalizePlaybackSettings(raw?.settings),
      customEffects:
        raw?.customEffects && typeof raw.customEffects === "object" && !Array.isArray(raw.customEffects)
          ? (raw.customEffects as Record<string, CustomEffectRecord>)
          : {},
    };
    this.rebuildCustomCache();
    this.syncCustomStyles();
  }

  private rebuildCustomCache(): void {
    this.validCustom.clear();
    this.customErrors.clear();
    for (const [key, rawRecord] of Object.entries(this.data.customEffects)) {
      const raw =
        rawRecord && typeof rawRecord === "object"
          ? ({ ...(rawRecord as unknown as Record<string, unknown>), id: key } as unknown as CustomEffectRecord)
          : rawRecord;
      const result = validateCustomRecord(raw, { allowBuiltinId: false });
      if (result.value) {
        this.validCustom.set(key, result.value);
      } else {
        this.customErrors.set(key, result.errors.join("; "));
      }
    }
  }

  private syncCustomStyles(): void {
    const wanted = new Set<string>();
    for (const [id, record] of this.validCustom) {
      if (!record.enabled) continue;
      wanted.add(id);
      let style = this.customStyleEls.get(id);
      if (!style) {
        style = document.createElement("style");
        style.setAttribute("data-text-effect", id);
        document.head.appendChild(style);
        this.customStyleEls.set(id, style);
      }
      if (style.textContent !== record.css) style.textContent = record.css;
    }
    for (const [id, style] of [...this.customStyleEls]) {
      if (!wanted.has(id)) {
        style.remove();
        this.customStyleEls.delete(id);
      }
    }
  }

  private applySettingsToCoordinators(): void {
    for (const coordinator of this.coordinators) coordinator.setSettings(this.data.settings);
  }

  getEnabledEffects(): Map<string, EffectDefinition> {
    const definitions = new Map<string, EffectDefinition>(BUILTIN_EFFECT_MAP);
    for (const record of this.validCustom.values()) {
      if (record.enabled) definitions.set(record.id, record);
    }
    return definitions;
  }

  getCustomLibraryEntries(): CustomLibraryEntry[] {
    const entries: CustomLibraryEntry[] = [];
    for (const [id, raw] of Object.entries(this.data.customEffects)) {
      const record = raw as unknown as CustomEffectRecord;
      entries.push({
        id,
        raw: record,
        definition: this.validCustom.get(id),
        error: this.customErrors.get(id),
        enabled: record?.enabled !== false,
      });
    }
    entries.sort((a, b) => a.id.localeCompare(b.id));
    return entries;
  }

  getCustomDefinitions(onlyValid = true): EffectDefinition[] {
    const definitions: EffectDefinition[] = [];
    for (const [id, raw] of Object.entries(this.data.customEffects)) {
      if (onlyValid) {
        const valid = this.validCustom.get(id);
        if (valid) definitions.push(valid);
      } else if (raw && typeof raw === "object") {
        definitions.push(raw as EffectDefinition);
      }
    }
    definitions.sort((a, b) => a.id.localeCompare(b.id));
    return definitions;
  }

  getCustomErrors(): Record<string, string> {
    return Object.fromEntries(this.customErrors);
  }

  makeLibraryBundle(): string {
    return JSON.stringify(toLibraryBundle(this.getCustomDefinitions(true)), null, 2);
  }

  uniqueCustomId(base: string): string {
    let candidate = base;
    let suffix = 2;
    while (BUILTIN_EFFECT_MAP.has(candidate) || this.data.customEffects[candidate]) {
      const tail = `-${suffix++}`;
      candidate = `${base.slice(0, 40 - tail.length)}${tail}`;
    }
    return candidate;
  }

  async updateSettings(settings: PlaybackSettings): Promise<void> {
    this.data.settings = normalizePlaybackSettings(settings);
    await this.saveData(this.data);
    this.applySettingsToCoordinators();
  }

  /** Store custom effects after a validated edit, import, enable, or delete. */
  async commitCustomEffects(refreshViews = true): Promise<void> {
    this.rebuildCustomCache();
    await this.saveData(this.data);
    this.syncCustomStyles();
    if (refreshViews) this.refreshViews();
    this.settingsTab?.refresh();
  }

  async saveCustomEffect(definition: EffectDefinition, replacedId?: string): Promise<void> {
    const existing = (replacedId ? this.data.customEffects[replacedId] : undefined) ?? this.data.customEffects[definition.id];
    const record: CustomEffectRecord = { ...definition, enabled: existing?.enabled !== false };
    if (replacedId && replacedId !== definition.id) delete this.data.customEffects[replacedId];
    this.data.customEffects[definition.id] = record;
    await this.commitCustomEffects();
  }

  async setCustomEnabled(id: string, enabled: boolean): Promise<void> {
    const existing = this.data.customEffects[id];
    if (!existing) return;
    this.data.customEffects[id] = { ...existing, enabled };
    await this.commitCustomEffects();
  }

  async removeCustomEffect(id: string): Promise<void> {
    delete this.data.customEffects[id];
    await this.commitCustomEffects();
  }

  /**
   * Import validated definitions. `replace` overwrites colliding custom IDs;
   * `copy` assigns new IDs. Built-in collisions always become copies.
   */
  async importCustomEffects(definitions: EffectDefinition[], mode: "replace" | "copy"): Promise<void> {
    for (const definition of definitions) {
      const builtInCollision = BUILTIN_EFFECT_MAP.has(definition.id);
      const customCollision = Boolean(this.data.customEffects[definition.id]);
      let id = definition.id;
      if (builtInCollision || (customCollision && mode === "copy")) id = this.uniqueCustomId(definition.id);
      const css = id === definition.id ? definition.css : rewriteEffectCssForNewId(definition.css, id, definition.id);
      this.data.customEffects[id] = { ...definition, id, css, enabled: true };
    }
    await this.commitCustomEffects();
  }

  getReadingCoordinator(container: Element): PlaybackCoordinator {
    let coordinator = this.readingCoordinators.get(container);
    if (!coordinator) {
      coordinator = new PlaybackCoordinator(this.data.settings);
      this.readingCoordinators.set(container, coordinator);
      this.coordinators.add(coordinator);
    }
    return coordinator;
  }

  getEditorCoordinator(view: EditorView): PlaybackCoordinator {
    let coordinator = this.editorCoordinators.get(view);
    if (!coordinator) {
      coordinator = new PlaybackCoordinator(this.data.settings);
      this.editorCoordinators.set(view, coordinator);
      this.coordinators.add(coordinator);
    }
    return coordinator;
  }

  releaseEditorCoordinator(view: EditorView): void {
    const coordinator = this.editorCoordinators.get(view);
    if (!coordinator) return;
    coordinator.destroy();
    this.coordinators.delete(coordinator);
    this.editorCoordinators.delete(view);
  }

  trackCoordinator(coordinator: PlaybackCoordinator): () => void {
    this.coordinators.add(coordinator);
    return () => {
      this.coordinators.delete(coordinator);
    };
  }

  nextReadingOrder(container: Element): number {
    const next = (this.readingOrders.get(container) ?? 0) + 1;
    this.readingOrders.set(container, next);
    return next;
  }

  nextEffectInstanceId(): string {
    return `te-inst-${++this.instanceCounter}`;
  }

  cleanupReadingBindings(): void {
    for (const binding of [...this.readingBindings]) binding.cleanup();
    this.readingBindings.clear();
  }

  refreshViews(): void {
    this.cleanupReadingBindings();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) return;
      const internal = view as unknown as { previewMode?: { rerender?: (force?: boolean) => void } };
      internal.previewMode?.rerender?.(true);
      const cm = (view.editor as unknown as { cm?: EditorView }).cm;
      if (cm) cm.dispatch({ effects: refreshEffectsEffect.of(null) });
    });
  }

  replayActiveView(): boolean {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return false;
    const preview = view.containerEl.querySelector(".markdown-preview-view");
    if (preview) {
      const coordinator = this.readingCoordinators.get(preview);
      if (coordinator) {
        coordinator.replayVisible();
        return true;
      }
    }
    const cm = (view.editor as unknown as { cm?: EditorView }).cm;
    if (cm) {
      const coordinator = this.editorCoordinators.get(cm);
      if (coordinator) {
        coordinator.replayVisible();
        return true;
      }
    }
    return false;
  }

  getBuiltinDefinitions(): EffectDefinition[] {
    return BUILTIN_EFFECTS;
  }
}
