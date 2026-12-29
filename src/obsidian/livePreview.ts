import { syntaxTree } from "@codemirror/language";
import { StateEffect, type EditorState, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { editorInfoField, editorLivePreviewField } from "obsidian";
import { applyVars, decorationVars, isGraphemeSafe, rootTimingVars, splitForUnit, unitVars, varsToStyle } from "../core/segment";
import {
  EFFECT_TOKEN_PATTERN,
  MAX_UNITS,
  NATIVE_HIGHLIGHT_COLORS,
  type EffectDefinition,
  type EffectUnit,
} from "../core/types";
import type { EffectHandle } from "../core/playback";
import type TextEffectsPlugin from "./main";

export const refreshEffectsEffect = StateEffect.define<null>();

interface Proposal {
  effectId: string;
  definition: EffectDefinition;
  colored: boolean;
  order: number;
  /** Full highlight range, including delimiters. */
  from: number;
  to: number;
  contentFrom: number;
  contentTo: number;
  tokenFrom: number;
  tokenTo: number;
  rawContent: string;
}

class DecorationWidget extends WidgetType {
  constructor(private readonly style: string) {
    super();
  }

  eq(other: DecorationWidget): boolean {
    return other.style === this.style;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "te-decoration te-decoration-widget";
    span.setAttribute("aria-hidden", "true");
    span.setAttribute("style", this.style);
    return span;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function isCodeNode(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes("code") || lower.includes("math") || lower.includes("html");
}

function codeRanges(state: EditorState, from: number, to: number): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (isCodeNode(node.name)) {
        ranges.push({ from: node.from, to: node.to });
        return false;
      }
      return true;
    },
  });
  return ranges;
}

function inRanges(pos: number, ranges: Array<{ from: number; to: number }>): boolean {
  return ranges.some((range) => pos >= range.from && pos < range.to);
}

function parseProposal(
  state: EditorState,
  from: number,
  to: number,
  definitions: Map<string, EffectDefinition>,
): Proposal | null {
  if (to <= from) return null;
  const raw = state.doc.sliceString(from, to);
  if (!raw.startsWith("==") || !raw.endsWith("==") || raw.length < 5) return null;

  let cursor = from + 2;
  const contentEnd = to - 2;
  let colored = false;
  for (const emoji of NATIVE_HIGHLIGHT_COLORS) {
    if (state.doc.sliceString(cursor, cursor + emoji.length) === emoji) {
      colored = true;
      cursor += emoji.length;
      break;
    }
  }
  const afterColor = state.doc.sliceString(cursor, contentEnd);
  const match = EFFECT_TOKEN_PATTERN.exec(afterColor);
  if (!match) return null;
  const effectId = match[1] ?? "";
  const definition = definitions.get(effectId);
  if (!definition) return null;
  const tokenTo = cursor + match[0].length;
  if (tokenTo > contentEnd) return null;
  return {
    effectId,
    definition,
    colored,
    order: from,
    from,
    to,
    contentFrom: tokenTo,
    contentTo: contentEnd,
    tokenFrom: cursor,
    tokenTo,
    rawContent: state.doc.sliceString(tokenTo, contentEnd),
  };
}

function collectProposals(view: EditorView, definitions: Map<string, EffectDefinition>): Proposal[] {
  const state = view.state;
  const tree = syntaxTree(state);
  const seen = new Set<string>();
  const proposals: Proposal[] = [];
  const add = (from: number, to: number): boolean => {
    const key = `${from}:${to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const proposal = parseProposal(state, from, to, definitions);
    if (proposal) proposals.push(proposal);
    return Boolean(proposal);
  };

  let treeHits = 0;
  for (const visible of view.visibleRanges) {
    tree.iterate({
      from: visible.from,
      to: visible.to,
      enter(node) {
        if (/highlight/i.test(node.name)) {
          const raw = state.doc.sliceString(node.from, node.to);
          if (raw.startsWith("==") && raw.endsWith("==") && add(node.from, node.to)) treeHits++;
          return false;
        }
        return true;
      },
    });
  }

  if (treeHits === 0) {
    // Fallback for parser builds that do not expose a highlight node.
    for (const visible of view.visibleRanges) {
      const text = state.doc.sliceString(visible.from, visible.to);
      const code = codeRanges(state, visible.from, visible.to);
      const regex = /==([^=\n]|[^=\n][\s\S]*?)==/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(text))) {
        const from = visible.from + match.index;
        const to = from + match[0].length;
        if (!inRanges(from, code)) add(from, to);
      }
    }
  }

  proposals.sort((a, b) => a.from - b.from);
  return proposals;
}

function selectionOverlaps(state: EditorState, proposals: Proposal[]): boolean {
  return state.selection.ranges.some((range) =>
    proposals.some((proposal) => range.from <= proposal.to && range.to >= proposal.from),
  );
}

function signatureOf(proposals: Proposal[]): string {
  return proposals
    .map((proposal) => `${proposal.effectId}|${proposal.colored ? 1 : 0}|${proposal.rawContent}`)
    .join("\u0001");
}

function unitPlan(definition: EffectDefinition, text: string): { pieces: ReturnType<typeof splitForUnit>; staggered: boolean; total: number } {
  let mode: EffectUnit = definition.unit;
  let pieces = splitForUnit(text, mode, mode === "grapheme" && !isGraphemeSafe(text));
  const count = (list: ReturnType<typeof splitForUnit>) => list.reduce((total, piece) => total + (piece.unit ? 1 : 0), 0);
  let total = count(pieces);

  if (mode === "grapheme" && total > MAX_UNITS) {
    mode = "word";
    pieces = splitForUnit(text, mode, false);
    total = count(pieces);
  }
  const staggered = mode !== "phrase" && definition.unit !== "phrase" && total <= MAX_UNITS;
  return { pieces, staggered, total: staggered ? total : 1 };
}

interface SpecWithProposal {
  proposal: Proposal;
  instanceId: string;
}

function buildDecorations(view: EditorView, specs: SpecWithProposal[]): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const { proposal, instanceId } of specs) {
    const { definition } = proposal;
    const text = view.state.doc.sliceString(proposal.contentFrom, proposal.contentTo);
    const plan = unitPlan(definition, text);
    const timingVars = rootTimingVars(definition, plan.total);
    const rootStyle = varsToStyle(timingVars);
    const rootClass = proposal.colored ? "te-effect" : "te-effect te-effect-only";
    ranges.push(
      Decoration.replace({}).range(proposal.tokenFrom, proposal.tokenTo),
      Decoration.mark({
        class: rootClass,
        attributes: {
          "data-effect": definition.id,
          "data-te-instance": instanceId,
          "data-te-count": String(plan.total),
          style: rootStyle,
        },
      }).range(proposal.contentFrom, proposal.contentTo),
    );

    const staggered = plan.staggered;
    let unitIndex = 0;
    let offset = proposal.contentFrom;
    for (const piece of plan.pieces) {
      const from = offset;
      const to = offset + piece.text.length;
      offset = to;
      if (!piece.unit) continue;
      const currentIndex = staggered ? unitIndex++ : 0;
      const count = plan.total;
      const unitVarsMap = unitVars(staggered ? definition : { ...definition, unit: "phrase", timing: { ...definition.timing, stagger: 0 } }, currentIndex, count);
      ranges.push(
        Decoration.mark({
          class: "te-unit",
          attributes: { style: varsToStyle(unitVarsMap) },
          inclusive: false,
        }).range(from, to),
      );
      const decorationCount = definition.decorations ?? 0;
      for (let slot = 0; slot < decorationCount; slot++) {
        const style = varsToStyle({ ...timingVars, ...decorationVars(definition, currentIndex, slot) });
        ranges.push(Decoration.widget({ widget: new DecorationWidget(style), side: 1 }).range(to));
      }
    }
  }
  return Decoration.set(ranges, true);
}

export function createLivePreviewExtension(plugin: TextEffectsPlugin) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      private proposals: Proposal[] = [];
      private signature = "";
      private instanceIds: string[] = [];
      private bindings: EffectHandle[] = [];
      private generation = 0;
      private scheduled: (() => void) | null = null;
      private wasLivePreview = false;

      constructor(private readonly view: EditorView) {
        this.rebuild(view, true);
      }

      update(update: ViewUpdate) {
        const forced = update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(refreshEffectsEffect)));
        const livePreview = update.state.field(editorLivePreviewField, false) === true;
        const modeChanged = livePreview !== this.wasLivePreview;
        if (update.docChanged || update.selectionSet || update.viewportChanged || forced || modeChanged) {
          this.rebuild(update.view, forced || modeChanged);
        }
      }

      destroy() {
        this.clearBindings();
        plugin.releaseEditorCoordinator(this.view);
      }

      private livePreviewActive(view: EditorView): boolean {
        if (view.state.field(editorLivePreviewField, false) !== true) return false;
        const info = view.state.field(editorInfoField, false);
        return Boolean(info);
      }

      private rebuild(view: EditorView, force: boolean): void {
        const active = this.livePreviewActive(view);
        this.wasLivePreview = active;
        const definitions = plugin.getEnabledEffects();
        const allProposals = active && definitions.size > 0 ? collectProposals(view, definitions) : [];
        const rendered = selectionOverlaps(view.state, allProposals)
          ? allProposals.filter(
              (proposal) =>
                !view.state.selection.ranges.some((range) => range.from <= proposal.to && range.to >= proposal.from),
            )
          : allProposals;
        const nextSignature = signatureOf(rendered);
        const canPreserve =
          !force &&
          active &&
          nextSignature === this.signature &&
          this.proposals.length === rendered.length &&
          this.bindings.length === rendered.length;

        if (canPreserve) {
          this.proposals = rendered;
          this.decorations = buildDecorations(
            view,
            rendered.map((proposal, index) => ({ proposal, instanceId: this.instanceIds[index] ?? "" })),
          );
          return;
        }

        this.clearBindings();
        this.proposals = rendered;
        this.signature = nextSignature;
        this.instanceIds = rendered.map(() => plugin.nextEffectInstanceId());
        this.decorations = buildDecorations(
          view,
          rendered.map((proposal, index) => ({ proposal, instanceId: this.instanceIds[index] ?? "" })),
        );

        if (rendered.length === 0) return;
        const generation = ++this.generation;
        const schedule = (callback: () => void): (() => void) => {
          if (typeof requestAnimationFrame === "function") {
            const id = requestAnimationFrame(callback);
            return () => cancelAnimationFrame(id);
          }
          const id = setTimeout(callback, 0) as unknown as number;
          return () => clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
        };
        this.scheduled = schedule(() => {
          this.scheduled = null;
          if (generation !== this.generation) return;
          const coordinator = plugin.getEditorCoordinator(view);
          for (let i = 0; i < this.proposals.length; i++) {
            const proposal = this.proposals[i];
            const instanceId = this.instanceIds[i];
            if (!proposal || !instanceId) continue;
            const handle = coordinator.register({
              id: instanceId,
              order: proposal.order,
              definition: proposal.definition,
              getRoots: () => Array.from(view.dom.querySelectorAll(`[data-te-instance="${instanceId}"]`)),
            });
            handle.setVisible(true);
            this.bindings.push(handle);
          }
        });
      }

      private clearBindings(): void {
        this.generation++;
        if (this.scheduled) {
          this.scheduled();
          this.scheduled = null;
        }
        for (const handle of this.bindings) handle.destroy();
        this.bindings = [];
        this.signature = "";
        this.proposals = [];
        this.instanceIds = [];
      }
    },
    {
      decorations: (instance) => instance.decorations,
    },
  );
}
