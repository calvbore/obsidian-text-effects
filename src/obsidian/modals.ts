import { ButtonComponent, Modal, Notice, Setting, type App } from "obsidian";
import { mountEffect } from "../core/mount";
import type { EffectDefinition, PlaybackSettings } from "../core/types";
import { parseImportJson, rewriteEffectCssForNewId, toBundle, validateEffectDefinition } from "../core/validate";
import { createNewEffectTemplate } from "../effects/template";
import type TextEffectsPlugin from "./main";

interface PreviewHandle {
  cleanup(): void;
  replay(): void;
}

function createPreview(plugin: TextEffectsPlugin, host: HTMLElement, definition: EffectDefinition, text = "Watch out!"): PreviewHandle {
  host.replaceChildren();
  const target = document.createElement("span");
  target.className = "te-preview-target";
  host.appendChild(target);
  const settings: PlaybackSettings = { ...plugin.data.settings, repeat: "once", across: "together" };
  const mounted = mountEffect(target, definition, { text, settings });
  const untrack = plugin.trackCoordinator(mounted.coordinator);
  return {
    replay: () => mounted.replay(),
    cleanup: () => {
      untrack();
      mounted.destroy();
    },
  };
}

function downloadText(filename: string, text: string, mime = "application/json"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openEffectEditorForCss(plugin: TextEffectsPlugin, css: string, suggestedName?: string): void {
  const id = plugin.uniqueCustomId("imported-effect");
  const name = suggestedName?.replace(/\.[^.]+$/, "").trim() || "Imported effect";
  const base = createNewEffectTemplate(id);
  const definition: EffectDefinition = {
    ...base,
    name,
    description: "Imported custom effect.",
    css: rewriteEffectCssForNewId(css, id),
  };
  new EffectEditorModal(plugin, { initial: definition, title: "New effect from CSS" }).open();
}

export class EffectPickerModal extends Modal {
  private readonly previews: PreviewHandle[] = [];

  constructor(
    private readonly plugin: TextEffectsPlugin,
    private readonly onChoose: (effectId: string) => void,
  ) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Apply text effect");
    this.contentEl.createEl("p", {
      text: "Effects apply to the whole highlight containing the cursor, or wrap the current selection.",
      cls: "te-modal-help",
    });
    const list = this.contentEl.createDiv({ cls: "te-picker-list" });
    for (const definition of this.plugin.getEnabledEffects().values()) {
      const item = list.createEl("button", { cls: "te-picker-item" });
      item.type = "button";
      const preview = item.createSpan({ cls: "te-picker-preview" });
      item.createSpan({ cls: "te-picker-name", text: definition.name });
      item.createSpan({ cls: "te-picker-description", text: definition.description });
      const handle = createPreview(this.plugin, preview, definition);
      this.previews.push(handle);
      item.addEventListener("mouseenter", () => handle.replay());
      item.addEventListener("focus", () => handle.replay());
      item.addEventListener("click", () => {
        this.close();
        this.onChoose(definition.id);
      });
    }
  }

  onClose(): void {
    for (const preview of this.previews) preview.cleanup();
    this.previews.length = 0;
    this.contentEl.empty();
  }
}

export interface EditorModalOptions {
  initial: EffectDefinition;
  originalId?: string;
  title: string;
}

export class EffectEditorModal extends Modal {
  private id: string;
  private name: string;
  private description: string;
  private unit: EffectDefinition["unit"];
  private duration: number;
  private stagger: number;
  private delay: number;
  private decorations: number;
  private css: string;
  private readonly originalId?: string;
  private preview: PreviewHandle | null = null;
  private previewHost!: HTMLElement;
  private errorsEl!: HTMLElement;
  private previewTimer: number | null = null;

  constructor(
    private readonly plugin: TextEffectsPlugin,
    options: EditorModalOptions,
  ) {
    super(plugin.app);
    this.originalId = options.originalId;
    this.id = options.initial.id;
    this.name = options.initial.name;
    this.description = options.initial.description;
    this.unit = options.initial.unit;
    this.duration = options.initial.timing.duration;
    this.stagger = options.initial.timing.stagger ?? 0;
    this.delay = options.initial.timing.delay ?? 0;
    this.decorations = options.initial.decorations ?? 0;
    this.css = options.initial.css;
    this.titleEl.setText(options.title);
  }

  onOpen(): void {
    this.modalEl.addClass("te-editor-modal");
    const content = this.contentEl;
    content.addClass("te-editor-content");

    new Setting(content)
      .setName("ID")
      .setDesc("Used in the token. Lowercase letters, digits, and hyphens. Existing notes using an old ID are not rewritten.")
      .addText((text) =>
        text.setValue(this.id).onChange((value) => {
          this.id = value.trim();
          this.schedulePreview();
        }),
      );
    new Setting(content)
      .setName("Name")
      .addText((text) =>
        text.setValue(this.name).onChange((value) => {
          this.name = value;
          this.schedulePreview();
        }),
      );
    new Setting(content)
      .setName("Description")
      .addText((text) =>
        text.setValue(this.description).onChange((value) => {
          this.description = value;
          this.schedulePreview();
        }),
      );
    new Setting(content)
      .setName("Animated unit")
      .setDesc("Phrase effects animate all words together. Letter effects use script-safe word fallback.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ phrase: "Phrase", word: "Word", grapheme: "Letter" })
          .setValue(this.unit)
          .onChange((value) => {
            this.unit = value as EffectDefinition["unit"];
            this.schedulePreview();
          }),
      );

    const timing = content.createDiv({ cls: "te-field-row" });
    new Setting(timing).setName("Duration (ms)").addText((text) => {
      text.inputEl.type = "number";
      text.setValue(String(this.duration)).onChange((value) => {
        this.duration = Number(value);
        this.schedulePreview();
      });
    });
    new Setting(timing).setName("Stagger (ms)").addText((text) => {
      text.inputEl.type = "number";
      text.setValue(String(this.stagger)).onChange((value) => {
        this.stagger = Number(value);
        this.schedulePreview();
      });
    });
    new Setting(timing).setName("Delay (ms)").addText((text) => {
      text.inputEl.type = "number";
      text.setValue(String(this.delay)).onChange((value) => {
        this.delay = Number(value);
        this.schedulePreview();
      });
    });
    new Setting(timing).setName("Decoration slots").addText((text) => {
      text.inputEl.type = "number";
      text.setValue(String(this.decorations)).onChange((value) => {
        this.decorations = Number(value);
        this.schedulePreview();
      });
    });

    const previewSetting = new Setting(content).setName("Preview").setDesc("Unsaved CSS is shown only here until you save.");
    previewSetting.settingEl.addClass("te-preview-setting");
    const previewWrap = previewSetting.controlEl.createDiv({ cls: "te-preview-wrap" });
    this.previewHost = previewWrap.createDiv({ cls: "te-preview-box" });
    const replay = previewWrap.createEl("button", { cls: "te-icon-button", text: "Play" });
    replay.type = "button";
    replay.addEventListener("click", () => this.preview?.replay());

    new Setting(content)
      .setName("CSS")
      .setDesc("Scope rules beneath .te-effect. Use .te-unit for animated ranges. No @import, remote URLs, or infinite animations.")
      .addTextArea((area) => {
        area.inputEl.addClass("te-css-editor");
        area.inputEl.spellcheck = false;
        area.setValue(this.css).onChange((value) => {
          this.css = value;
          this.schedulePreview();
        });
      });

    this.errorsEl = content.createDiv({ cls: "te-editor-errors" });

    const actions = content.createDiv({ cls: "te-modal-actions" });
    const save = new ButtonComponent(actions).setButtonText("Save").setCta().onClick(() => void this.save());
    save.buttonEl.type = "button";
    const cancel = new ButtonComponent(actions).setButtonText("Cancel").onClick(() => this.close());
    cancel.buttonEl.type = "button";
    this.refreshPreview();
  }

  onClose(): void {
    if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
    this.previewTimer = null;
    this.preview?.cleanup();
    this.preview = null;
    this.contentEl.empty();
  }

  private candidate(): EffectDefinition {
    return {
      id: this.id,
      name: this.name,
      description: this.description,
      unit: this.unit,
      timing: { duration: this.duration, stagger: this.stagger, delay: this.delay },
      decorations: this.decorations,
      css: this.css,
    };
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      this.refreshPreview();
    }, 280);
  }

  private refreshPreview(): void {
    this.errorsEl.empty();
    const result = validateEffectDefinition(this.candidate(), { allowBuiltinId: true });
    if (!result.value) {
      this.errorsEl.createEl("ul");
      const list = this.errorsEl.querySelector("ul");
      for (const error of result.errors) list?.createEl("li", { text: error });
      return;
    }
    this.preview?.cleanup();
    this.preview = createPreview(this.plugin, this.previewHost, result.value);
  }

  private async save(): Promise<void> {
    const result = validateEffectDefinition(this.candidate(), { allowBuiltinId: false });
    if (!result.value) {
      this.errorsEl.empty();
      const list = this.errorsEl.createEl("ul");
      for (const error of result.errors) list.createEl("li", { text: error });
      new Notice("Effect was not saved. Fix the validation errors first.");
      return;
    }
    const definition = result.value;
    if (definition.id !== this.originalId && this.plugin.data.customEffects[definition.id]) {
      this.errorsEl.empty();
      this.errorsEl.createEl("p", { text: `An effect with ID "${definition.id}" already exists. Choose a different ID.` });
      return;
    }
    await this.plugin.saveCustomEffect(definition, this.originalId);
    new Notice(`Saved effect "${definition.name}".`);
    this.close();
  }
}

export class ImportEffectsModal extends Modal {
  private text = "";
  private files: Array<{ name: string; text: string }> = [];
  private resolved: EffectDefinition[] = [];
  private statusEl!: HTMLElement;
  private conflictEl!: HTMLElement;
  private areaEl!: HTMLTextAreaElement;

  constructor(private readonly plugin: TextEffectsPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Import text effects");
    this.contentEl.createEl("p", {
      cls: "te-modal-help",
      text: "Paste an effect bundle, a library backup, or raw CSS. You can also select one or more bundle files, or an effect.json paired with effect.css.",
    });

    const fileLabel = this.contentEl.createEl("label", { cls: "te-file-label", text: "Select effect files" });
    const fileInput = fileLabel.createEl("input");
    fileInput.type = "file";
    fileInput.multiple = true;
    fileInput.accept = ".json,.css,application/json,text/css";
    fileInput.addEventListener("change", () => {
      void this.readFiles(fileInput.files);
    });

    const area = this.contentEl.createEl("textarea", {
      cls: "te-import-text",
      attr: { placeholder: "Paste bundle JSON, library backup JSON, or raw CSS…", spellcheck: "false" },
    });
    this.areaEl = area;
    area.addEventListener("input", () => {
      this.text = area.value;
      this.conflictEl.empty();
    });

    this.statusEl = this.contentEl.createDiv({ cls: "te-editor-errors" });
    this.conflictEl = this.contentEl.createDiv({ cls: "te-conflict-actions" });

    const actions = this.contentEl.createDiv({ cls: "te-modal-actions" });
    const importButton = new ButtonComponent(actions).setButtonText("Import").setCta().onClick(() => void this.submit());
    importButton.buttonEl.type = "button";
    const cancel = new ButtonComponent(actions).setButtonText("Cancel").onClick(() => this.close());
    cancel.buttonEl.type = "button";
  }

  private showErrors(errors: string[]): void {
    this.statusEl.empty();
    const list = this.statusEl.createEl("ul");
    for (const error of errors) list.createEl("li", { text: error });
  }

  private async readFiles(fileList: FileList | null): Promise<void> {
    this.files = [];
    this.text = "";
    this.areaEl.value = "";
    if (!fileList) return;
    for (const file of Array.from(fileList)) {
      this.files.push({ name: file.name, text: await file.text() });
    }
    this.conflictEl.empty();
    await this.importFiles();
  }

  private filenameBase(name: string): string {
    return name.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").toLowerCase();
  }

  private async importFiles(): Promise<void> {
    const jsonFiles = this.files.filter((file) => /\.json$/i.test(file.name));
    const cssFiles = this.files.filter((file) => /\.css$/i.test(file.name));
    if (cssFiles.length > 0 && jsonFiles.length === 0) {
      openEffectEditorForCss(this.plugin, cssFiles[0]?.text ?? "", cssFiles[0]?.name);
      this.close();
      return;
    }
    if (jsonFiles.length === 0) {
      this.showErrors(["No .json or .css files were selected."]);
      return;
    }

    const definitions: EffectDefinition[] = [];
    const errors: string[] = [];
    for (const jsonFile of jsonFiles) {
      let text = jsonFile.text;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const bundle = parsed.format === "text-effect" || (parsed.effect && !parsed.format) ? parsed : null;
        if (bundle && typeof bundle.css !== "string") {
          const base = this.filenameBase(jsonFile.name);
          const paired =
            cssFiles.find((file) => this.filenameBase(file.name) === base) ??
            (jsonFiles.length === 1 && cssFiles.length === 1 ? cssFiles[0] : undefined);
          if (paired) {
            parsed.css = paired.text;
            text = JSON.stringify(parsed);
          }
        }
      } catch {
        // Let parseImportJson report the syntax error.
      }
      const parsed = parseImportJson(text, { allowBuiltinId: true });
      if (parsed.value) definitions.push(...parsed.value);
      errors.push(...parsed.errors.map((error) => `${jsonFile.name}: ${error}`));
    }
    if (errors.length > 0) {
      this.showErrors(errors);
      return;
    }
    this.handleDefinitions(definitions);
  }

  private async submit(): Promise<void> {
    this.statusEl.empty();
    this.conflictEl.empty();
    if (this.files.length > 0 && !this.text.trim()) {
      await this.importFiles();
      return;
    }
    const text = this.text.trim();
    if (!text) {
      this.showErrors(["Paste a bundle or select effect files first."]);
      return;
    }
    const parsed = parseImportJson(text, { allowBuiltinId: true });
    if (parsed.value) {
      this.handleDefinitions(parsed.value);
      return;
    }
    if (/\{[\s\S]*\}/.test(text)) {
      this.close();
      openEffectEditorForCss(this.plugin, text);
      return;
    }
    this.showErrors(parsed.errors);
  }

  private async applyImport(mode: "replace" | "copy"): Promise<void> {
    await this.plugin.importCustomEffects(this.resolved, mode);
    new Notice(`Imported ${this.resolved.length} effect${this.resolved.length === 1 ? "" : "s"}.`);
    this.close();
  }

  private handleDefinitions(definitions: EffectDefinition[]): void {
    if (definitions.length === 0) {
      this.showErrors(["No effects were found in the import."]);
      return;
    }
    this.resolved = definitions;
    const conflicts = definitions.filter((definition) => Boolean(this.plugin.data.customEffects[definition.id]));
    const builtinCollisions = definitions.filter((definition) => this.plugin.getBuiltinDefinitions().some((builtin) => builtin.id === definition.id));
    if (conflicts.length === 0) {
      void this.applyImport("replace");
      return;
    }
    this.statusEl.empty();
    this.conflictEl.empty();
    const names = conflicts.map((definition) => definition.id).join(", ");
    this.conflictEl.createEl("p", { text: `These custom effect IDs already exist: ${names}.` });
    if (builtinCollisions.length > 0) {
      this.conflictEl.createEl("p", { text: "Built-in ID collisions are always imported as copies with new IDs." });
    }
    const actions = this.conflictEl.createDiv({ cls: "te-modal-actions" });
    const replace = new ButtonComponent(actions).setButtonText("Replace existing").setWarning().onClick(() => void this.applyImport("replace"));
    replace.buttonEl.type = "button";
    const copy = new ButtonComponent(actions).setButtonText("Keep both as copies").setCta().onClick(() => void this.applyImport("copy"));
    copy.buttonEl.type = "button";
    const cancel = new ButtonComponent(actions).setButtonText("Cancel").onClick(() => this.close());
    cancel.buttonEl.type = "button";
  }
}

export class ExportModal extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly text: string,
    private readonly filename: string,
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(this.heading);
    const area = this.contentEl.createEl("textarea", { cls: "te-export-text" });
    area.readOnly = true;
    area.spellcheck = false;
    area.value = this.text;
    const actions = this.contentEl.createDiv({ cls: "te-modal-actions" });
    const copy = new ButtonComponent(actions).setButtonText("Copy").setCta().onClick(async () => {
      try {
        await navigator.clipboard.writeText(this.text);
        new Notice("Copied to clipboard.");
      } catch {
        new Notice("Could not copy automatically. Select the text and copy it manually.");
      }
    });
    copy.buttonEl.type = "button";
    const download = new ButtonComponent(actions).setButtonText("Download").onClick(() => downloadText(this.filename, this.text));
    download.buttonEl.type = "button";
    const close = new ButtonComponent(actions).setButtonText("Close").onClick(() => this.close());
    close.buttonEl.type = "button";
  }
}

export class ConfirmModal extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly message: string,
    private readonly confirmLabel: string,
    private readonly onConfirm: () => void | Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(this.heading);
    this.contentEl.createEl("p", { text: this.message });
    const actions = this.contentEl.createDiv({ cls: "te-modal-actions" });
    const confirm = new ButtonComponent(actions).setButtonText(this.confirmLabel).setWarning().onClick(async () => {
      this.close();
      await this.onConfirm();
    });
    confirm.buttonEl.type = "button";
    const cancel = new ButtonComponent(actions).setButtonText("Cancel").onClick(() => this.close());
    cancel.buttonEl.type = "button";
  }
}
