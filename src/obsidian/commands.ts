import { MarkdownView, Notice, type Editor } from "obsidian";
import { NATIVE_HIGHLIGHT_COLORS } from "../core/types";
import { EffectPickerModal } from "./modals";
import type TextEffectsPlugin from "./main";

interface HighlightSpan {
  start: number;
  end: number;
}

function nativeColorLength(text: string): number {
  for (const color of NATIVE_HIGHLIGHT_COLORS) {
    if (text.startsWith(color)) return color.length;
  }
  return 0;
}

function findEnclosingHighlight(line: string, fromCh: number, toCh: number): HighlightSpan | null {
  const marks: number[] = [];
  let index = 0;
  while (index < line.length) {
    const found = line.indexOf("==", index);
    if (found < 0) break;
    marks.push(found);
    index = found + 2;
  }
  for (let i = 0; i + 1 < marks.length; i += 2) {
    const start = marks[i] ?? 0;
    const end = (marks[i + 1] ?? 0) + 2;
    if (start <= fromCh && toCh <= end) return { start, end };
  }
  return null;
}

function trimSelection(editor: Editor): { from: { line: number; ch: number }; to: { line: number; ch: number }; text: string } | null {
  let from = editor.getCursor("from");
  let to = editor.getCursor("to");
  const raw = editor.getRange(from, to);
  const leading = raw.length - raw.trimStart().length;
  const trailing = raw.length - raw.trimEnd().length;
  if (leading + trailing >= raw.length) return null;
  const newFrom = { line: from.line, ch: from.ch + leading };
  const newTo = { line: to.line, ch: to.ch - trailing };
  if (newFrom.line === newTo.line && newFrom.ch === newTo.ch) return null;
  from = newFrom;
  to = newTo;
  const text = editor.getRange(from, to);
  if (!text.trim()) return null;
  return { from, to, text };
}

function insertEffectInHighlight(editor: Editor, lineNumber: number, line: string, highlight: HighlightSpan, effectId: string): void {
  const innerStart = highlight.start + 2;
  const innerEnd = highlight.end - 2;
  const inner = line.slice(innerStart, innerEnd);
  const colorLength = nativeColorLength(inner);
  const afterColor = inner.slice(colorLength);
  const existing = /^\{[a-z][a-z0-9-]{0,39}\}/.exec(afterColor);
  const token = `{${effectId}}`;
  if (existing) {
    editor.replaceRange(
      token,
      { line: lineNumber, ch: innerStart + colorLength },
      { line: lineNumber, ch: innerStart + colorLength + existing[0].length },
    );
  } else {
    editor.replaceRange(token, { line: lineNumber, ch: innerStart + colorLength });
  }
}

export function applyEffectToEditor(editor: Editor, effectId: string): void {
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  const empty = from.line === to.line && from.ch === to.ch;

  if (from.line === to.line) {
    const line = editor.getLine(from.line);
    const highlight = findEnclosingHighlight(line, from.ch, to.ch);
    if (highlight) {
      insertEffectInHighlight(editor, from.line, line, highlight, effectId);
      return;
    }
  }

  if (empty) throw new Error("Place the cursor inside an existing highlight or select some text first.");
  const trimmed = trimSelection(editor);
  if (!trimmed) throw new Error("The selection is only whitespace.");
  editor.replaceRange(`=={${effectId}}${trimmed.text}==`, trimmed.from, trimmed.to);
}

export function removeEffectFromEditor(editor: Editor): boolean {
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  if (from.line !== to.line) return false;
  const line = editor.getLine(from.line);
  const highlight = findEnclosingHighlight(line, from.ch, to.ch);
  if (!highlight) return false;
  const innerStart = highlight.start + 2;
  const innerEnd = highlight.end - 2;
  const inner = line.slice(innerStart, innerEnd);
  const colorLength = nativeColorLength(inner);
  const afterColor = inner.slice(colorLength);
  const existing = /^\{[a-z][a-z0-9-]{0,39}\}/.exec(afterColor);
  if (!existing) return false;
  editor.replaceRange("", { line: from.line, ch: innerStart + colorLength }, { line: from.line, ch: innerStart + colorLength + existing[0].length });
  return true;
}

export function registerTextEffectCommands(plugin: TextEffectsPlugin): void {
  plugin.addCommand({
    id: "apply-text-effect",
    name: "Apply text effect…",
    editorCallback: (editor) => {
      const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view) return;
      new EffectPickerModal(plugin, (effectId) => {
        try {
          applyEffectToEditor(editor, effectId);
        } catch (error) {
          new Notice(error instanceof Error ? error.message : String(error));
        }
      }).open();
    },
  });

  plugin.addCommand({
    id: "remove-text-effect",
    name: "Remove text effect",
    editorCallback: (editor) => {
      if (!removeEffectFromEditor(editor)) {
        new Notice("Place the cursor inside a highlighted text effect first.");
      }
    },
  });

  plugin.addCommand({
    id: "replay-text-effects",
    name: "Replay text effects in active pane",
    callback: () => {
      if (!plugin.replayActiveView()) {
        new Notice("No visible text effects in the active note.");
      }
    },
  });
}
