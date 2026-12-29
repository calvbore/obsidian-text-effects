import { Notice, PluginSettingTab, Setting, setIcon, type App, type Plugin } from "obsidian";
import { mountEffect } from "../core/mount";
import { BUILTIN_IDS, type EffectDefinition, type PlaybackSettings } from "../core/types";
import { rewriteEffectCssForNewId, toBundle } from "../core/validate";
import { createNewEffectTemplate } from "../effects/template";
import {
  ConfirmModal,
  EffectEditorModal,
  ExportModal,
  ImportEffectsModal,
} from "./modals";
import type TextEffectsPlugin from "./main";
import type { CustomLibraryEntry } from "./main";

interface PreviewHandle {
  cleanup(): void;
  replay(): void;
}

function createLibraryPreview(plugin: TextEffectsPlugin, host: HTMLElement, definition: EffectDefinition): PreviewHandle {
  host.replaceChildren();
  const target = document.createElement("span");
  target.className = "te-preview-target";
  host.appendChild(target);
  const settings: PlaybackSettings = { ...plugin.data.settings, repeat: "once", across: "together" };
  const mounted = mountEffect(target, definition, { text: "Watch out!", settings });
  const untrack = plugin.trackCoordinator(mounted.coordinator);
  return {
    replay: () => mounted.replay(),
    cleanup: () => {
      untrack();
      mounted.destroy();
    },
  };
}

function smallButton(parent: HTMLElement, text: string, onClick: () => void, extraClass = ""): HTMLButtonElement {
  const button = parent.createEl("button", { cls: `te-small-button ${extraClass}`.trim(), text });
  button.type = "button";
  button.addEventListener("click", (event) => {
    event.preventDefault();
    onClick();
  });
  return button;
}

function iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = parent.createEl("button", { cls: "te-icon-button", attr: { "aria-label": label, title: label } });
  button.type = "button";
  setIcon(button, icon);
  button.addEventListener("click", (event) => {
    event.preventDefault();
    onClick();
  });
  return button;
}

export class TextEffectsSettingTab extends PluginSettingTab {
  private previews: PreviewHandle[] = [];

  constructor(app: App, private readonly plugin: TextEffectsPlugin) {
    super(app, plugin as Plugin);
  }

  refresh(): void {
    if (this.containerEl.isConnected) this.display();
  }

  hide(): void {
    this.clearPreviews();
  }

  private clearPreviews(): void {
    for (const preview of this.previews) preview.cleanup();
    this.previews.length = 0;
  }

  display(): void {
    this.clearPreviews();
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("te-settings");

    this.displayPlayback(containerEl);
    this.displayEffects(containerEl);
  }

  private displayPlayback(containerEl: HTMLElement): void {
    new Setting(containerEl).setName("Playback").setHeading();

    new Setting(containerEl)
      .setName("Repeat effects")
      .setDesc("Once plays when an effect becomes visible. Loop repeats after the interval below while it stays visible.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ once: "Once", loop: "Loop" })
          .setValue(this.plugin.data.settings.repeat)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ ...this.plugin.data.settings, repeat: value === "loop" ? "loop" : "once" });
          }),
      );

    new Setting(containerEl)
      .setName("Time between loops")
      .setDesc("Seconds to wait after a playback cycle finishes.")
      .addSlider((slider) =>
        slider
          .setLimits(0, 10, 0.25)
          .setValue(this.plugin.data.settings.loopIntervalMs / 1000)
          .setDynamicTooltip()
          .onChange(async (value) => {
            await this.plugin.updateSettings({ ...this.plugin.data.settings, loopIntervalMs: Math.round(value * 1000) });
          }),
      );

    new Setting(containerEl)
      .setName("Across separate effects")
      .setDesc("Together starts each visible effect independently. One after another queues effects in document order within each pane.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ together: "Together", after: "One after another" })
          .setValue(this.plugin.data.settings.across)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ ...this.plugin.data.settings, across: value === "after" ? "after" : "together" });
          }),
      );

    new Setting(containerEl)
      .setName("Gap between effects")
      .setDesc("Seconds to pause after one effect finishes before the next starts in sequential mode.")
      .addSlider((slider) =>
        slider
          .setLimits(0, 2, 0.05)
          .setValue(this.plugin.data.settings.gapMs / 1000)
          .setDynamicTooltip()
          .onChange(async (value) => {
            await this.plugin.updateSettings({ ...this.plugin.data.settings, gapMs: Math.round(value * 1000) });
          }),
      );

    containerEl.createEl("p", {
      cls: "te-settings-note",
      text: "Animation length and word or letter stagger are defined by each effect. Reduced-motion preferences always disable animation and looping.",
    });
  }

  private displayEffects(containerEl: HTMLElement): void {
    new Setting(containerEl).setName("Effects").setHeading();
    containerEl.createEl("p", {
      cls: "te-settings-note",
      text: "Built-in effects are bundled and read-only. Custom effects are stored in this plugin's data.json; import or export bundles to share them.",
    });

    const actions = containerEl.createDiv({ cls: "te-library-actions" });
    smallButton(actions, "New effect", () => this.openNewEffect(), "mod-cta");
    smallButton(actions, "Import", () => new ImportEffectsModal(this.plugin).open());
    smallButton(actions, "Export library", () => this.exportLibrary());

    containerEl.createEl("h3", { text: "Built-in effects" });
    const builtinGrid = containerEl.createDiv({ cls: "te-effect-grid" });
    for (const definition of this.plugin.getBuiltinDefinitions()) {
      this.addEffectCard(builtinGrid, definition);
    }

    containerEl.createEl("h3", { text: "Custom effects" });
    const entries = this.plugin.getCustomLibraryEntries();
    if (entries.length === 0) {
      containerEl.createEl("p", {
        cls: "te-empty-state",
        text: "No custom effects yet. Create one from a template, duplicate a built-in, or import a bundle.",
      });
      return;
    }
    const customGrid = containerEl.createDiv({ cls: "te-effect-grid" });
    for (const entry of entries) this.addCustomCard(customGrid, entry);
  }

  private addEffectCard(parent: HTMLElement, definition: EffectDefinition): void {
    const card = parent.createDiv({ cls: "te-effect-card" });
    const previewHost = card.createDiv({ cls: "te-preview-box" });
    const handle = createLibraryPreview(this.plugin, previewHost, definition);
    this.previews.push(handle);

    const body = card.createDiv({ cls: "te-effect-body" });
    const heading = body.createDiv({ cls: "te-effect-heading" });
    heading.createSpan({ cls: "te-effect-name", text: definition.name });
    heading.createSpan({ cls: "te-badge", text: this.unitLabel(definition.unit) });
    body.createEl("p", { cls: "te-effect-description", text: definition.description });
    body.createEl("p", {
      cls: "te-effect-meta",
      text: `${definition.timing.duration} ms${definition.decorations ? ` · ${definition.decorations} decoration slot${definition.decorations === 1 ? "" : "s"}` : ""}`,
    });

    const actions = body.createDiv({ cls: "te-effect-actions" });
    iconButton(actions, "play", `Play ${definition.name}`, () => handle.replay());
    smallButton(actions, "Duplicate as custom", () => this.duplicateEffect(definition));
  }

  private addCustomCard(parent: HTMLElement, entry: CustomLibraryEntry): void {
    if (!entry.definition) {
      const card = parent.createDiv({ cls: "te-effect-card te-effect-card-error" });
      const body = card.createDiv({ cls: "te-effect-body" });
      body.createEl("strong", { text: entry.id });
      body.createEl("p", { cls: "te-effect-error", text: entry.error ?? "This custom effect is invalid and was not loaded." });
      const actions = body.createDiv({ cls: "te-effect-actions" });
      smallButton(actions, "Delete", () => this.confirmDelete(entry.id), "mod-warning");
      return;
    }

    const definition = entry.definition;
    const card = parent.createDiv({ cls: `te-effect-card${entry.enabled ? "" : " te-effect-disabled"}` });
    const previewHost = card.createDiv({ cls: "te-preview-box" });
    const handle = createLibraryPreview(this.plugin, previewHost, definition);
    this.previews.push(handle);

    const body = card.createDiv({ cls: "te-effect-body" });
    const heading = body.createDiv({ cls: "te-effect-heading" });
    heading.createSpan({ cls: "te-effect-name", text: definition.name });
    heading.createSpan({ cls: "te-badge", text: this.unitLabel(definition.unit) });
    if (!entry.enabled) heading.createSpan({ cls: "te-badge te-badge-muted", text: "Disabled" });
    body.createEl("p", { cls: "te-effect-description", text: definition.description });
    body.createEl("p", { cls: "te-effect-meta", text: `${definition.id} · ${definition.timing.duration} ms` });

    const actions = body.createDiv({ cls: "te-effect-actions" });
    iconButton(actions, "play", `Play ${definition.name}`, () => handle.replay());
    const toggleLabel = actions.createEl("label", { cls: "te-toggle-label" });
    const checkbox = toggleLabel.createEl("input");
    checkbox.type = "checkbox";
    checkbox.checked = entry.enabled;
    checkbox.addEventListener("change", () => {
      void this.plugin.setCustomEnabled(entry.id, checkbox.checked);
    });
    toggleLabel.createSpan({ text: "Enabled" });
    smallButton(actions, "Edit", () => this.editEffect(definition));
    smallButton(actions, "Export", () => this.exportEffect(definition));
    smallButton(actions, "Duplicate", () => this.duplicateEffect(definition));
    smallButton(actions, "Delete", () => this.confirmDelete(definition.id), "mod-warning");
  }

  private unitLabel(unit: EffectDefinition["unit"]): string {
    return unit === "phrase" ? "Phrase" : unit === "word" ? "Word" : "Letter";
  }

  private openNewEffect(): void {
    const id = this.plugin.uniqueCustomId("custom-effect");
    new EffectEditorModal(this.plugin, { initial: createNewEffectTemplate(id), title: "New custom effect" }).open();
  }

  private editEffect(definition: EffectDefinition): void {
    new EffectEditorModal(this.plugin, {
      initial: { ...definition, timing: { ...definition.timing } },
      originalId: definition.id,
      title: `Edit ${definition.name}`,
    }).open();
  }

  private duplicateEffect(definition: EffectDefinition): void {
    const id = this.plugin.uniqueCustomId(definition.id);
    const duplicate: EffectDefinition = {
      ...definition,
      id,
      name: `${definition.name} copy`,
      timing: { ...definition.timing },
      css: rewriteEffectCssForNewId(definition.css, id, definition.id),
    };
    new EffectEditorModal(this.plugin, { initial: duplicate, title: `Duplicate ${definition.name}` }).open();
  }

  private exportEffect(definition: EffectDefinition): void {
    const text = JSON.stringify(toBundle(definition), null, 2);
    new ExportModal(this.app, `Export ${definition.name}`, text, `text-effect-${definition.id}.json`).open();
  }

  private exportLibrary(): void {
    const definitions = this.plugin.getCustomDefinitions(true);
    if (definitions.length === 0) {
      new Notice("There are no valid custom effects to export.");
      return;
    }
    new ExportModal(this.app, "Export custom effect library", this.plugin.makeLibraryBundle(), "text-effects-library.json").open();
  }

  private confirmDelete(id: string): void {
    new ConfirmModal(
      this.app,
      "Delete custom effect?",
      `Delete "${id}"? Notes using {${id}} will show the token literally until another effect is applied.`,
      "Delete effect",
      async () => {
        await this.plugin.removeCustomEffect(id);
        new Notice(`Deleted custom effect "${id}".`);
      },
    ).open();
  }
}

// Keep the built-in list referenced so an accidental registry drift is caught at build time.
void BUILTIN_IDS;
