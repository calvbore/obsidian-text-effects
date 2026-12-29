import type { EffectDefinition, EffectUnit } from "./types";
import { MAX_UNITS } from "./types";
import {
  applyVars,
  decorationVars,
  isGraphemeSafe,
  rootTimingVars,
  splitForUnit,
  unitVars,
  type TextPiece,
} from "./segment";

export interface PreparedEffect {
  host: HTMLElement;
  cleanup: () => void;
}

export interface PrepareElementOptions {
  /** Number of leading characters to remove (the `{effect}` token). */
  tokenLength?: number;
  /** Whether a native highlight colour is active. */
  colored?: boolean;
}

interface NodePieces {
  node: Text;
  pieces: TextPiece[];
}

function textNodesIn(root: HTMLElement): Text[] {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest("script, style, noscript, .te-decoration")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    if (walker.currentNode.nodeValue) nodes.push(walker.currentNode as Text);
  }
  return nodes;
}

function removeLeadingCharacters(root: HTMLElement, count: number): void {
  if (count <= 0) return;
  let remaining = count;
  const nodes = textNodesIn(root);
  for (const node of nodes) {
    if (remaining <= 0) break;
    const value = node.nodeValue ?? "";
    if (value.length <= remaining) {
      remaining -= value.length;
      node.remove();
    } else {
      node.nodeValue = value.slice(remaining);
      remaining = 0;
    }
  }
}

function unitCount(pieces: TextPiece[]): number {
  let count = 0;
  for (const part of pieces) if (part.unit) count++;
  return count;
}

function segmentedPieces(nodes: Text[], unit: EffectUnit, wordFallback: boolean): NodePieces[] {
  return nodes.map((node) => ({ node, pieces: splitForUnit(node.nodeValue ?? "", unit, wordFallback) }));
}

function pieceTotal(segmented: NodePieces[]): number {
  let total = 0;
  for (const part of segmented) total += unitCount(part.pieces);
  return total;
}

export function prepareElementEffect(
  host: HTMLElement,
  definition: EffectDefinition,
  options: PrepareElementOptions = {},
): PreparedEffect {
  const doc = host.ownerDocument;
  const originalFragment = doc.createDocumentFragment();
  while (host.firstChild) originalFragment.appendChild(host.firstChild);

  const originalClass = host.getAttribute("class");
  const originalStyle = host.getAttribute("style");
  const originalEffect = host.getAttribute("data-effect");
  const originalCount = host.getAttribute("data-te-count");

  const working = originalFragment.cloneNode(true) as DocumentFragment;
  host.replaceChildren(working);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    host.removeAttribute("data-playing");
    if (originalClass === null) host.removeAttribute("class");
    else host.setAttribute("class", originalClass);
    if (originalStyle === null) host.removeAttribute("style");
    else host.setAttribute("style", originalStyle);
    if (originalEffect === null) host.removeAttribute("data-effect");
    else host.setAttribute("data-effect", originalEffect);
    if (originalCount === null) host.removeAttribute("data-te-count");
    else host.setAttribute("data-te-count", originalCount);
    host.replaceChildren(originalFragment);
  };

  try {
    removeLeadingCharacters(host, options.tokenLength ?? 0);

    host.classList.add("te-effect");
    if (!options.colored) host.classList.add("te-effect-only");
    host.setAttribute("data-effect", definition.id);

    const nodes = textNodesIn(host);
    const text = host.textContent ?? "";
    let mode: EffectUnit = definition.unit;
    const scaleSafe = mode === "grapheme" && isGraphemeSafe(text);
    let segmented = segmentedPieces(nodes, mode, mode === "grapheme" && !scaleSafe);
    let total = pieceTotal(segmented);

    if (mode === "grapheme" && total > MAX_UNITS) {
      mode = "word";
      segmented = segmentedPieces(nodes, mode, false);
      total = pieceTotal(segmented);
    }
    const staggered = mode !== "phrase" && definition.unit !== "phrase" && total <= MAX_UNITS;
    const timingDefinition: EffectDefinition = staggered
      ? definition
      : { ...definition, unit: "phrase", timing: { ...definition.timing, stagger: 0 } };
    const rootCount = staggered ? total : 1;

    applyVars(host, rootTimingVars(timingDefinition, rootCount));
    host.setAttribute("data-te-count", String(rootCount));

    let unitIndex = 0;
    for (const { node, pieces } of segmented) {
      const fragment = doc.createDocumentFragment();
      for (const piece of pieces) {
        if (!piece.unit) {
          fragment.appendChild(doc.createTextNode(piece.text));
          continue;
        }
        const currentIndex = staggered ? unitIndex++ : 0;
        const unit = doc.createElement("span");
        unit.className = "te-unit";
        applyVars(unit, unitVars(timingDefinition, currentIndex, rootCount));
        unit.appendChild(doc.createTextNode(piece.text));
        const decorationCount = definition.decorations ?? 0;
        for (let slot = 0; slot < decorationCount; slot++) {
          const decoration = doc.createElement("span");
          decoration.className = "te-decoration";
          decoration.setAttribute("aria-hidden", "true");
          decoration.setAttribute("data-te-decoration", String(slot));
          applyVars(decoration, decorationVars(definition, currentIndex, slot));
          unit.appendChild(decoration);
        }
        fragment.appendChild(unit);
      }
      node.parentNode?.replaceChild(fragment, node);
    }
  } catch (error) {
    cleanup();
    throw error;
  }

  return { host, cleanup };
}
