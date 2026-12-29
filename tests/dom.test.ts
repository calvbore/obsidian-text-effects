import { describe, expect, it } from "vitest";
import { prepareElementEffect } from "../src/core/dom";
import type { EffectDefinition } from "../src/core/types";
import { effectDefinition, effectRoot, makeDefinition } from "./helpers";

describe("prepareElementEffect", () => {
  it("removes the token, wraps phrase words, and restores original DOM", () => {
    const root = effectRoot("{shake}Watch out!");
    const definition = effectDefinition("shake");
    const prepared = prepare(root, definition, { tokenLength: "{shake}".length });

    expect(root.textContent).toBe("Watch out!");
    expect(root.classList.contains("te-effect")).toBe(true);
    expect(root.classList.contains("te-effect-only")).toBe(true);
    expect(root.dataset.effect).toBe("shake");
    expect(Array.from(root.querySelectorAll(".te-unit")).map((unit) => unit.textContent)).toEqual(["Watch", "out!"]);
    expect(root.style.getPropertyValue("--te-duration")).toBe("700ms");

    prepared.cleanup();
    expect(root.textContent).toBe("{shake}Watch out!");
    expect(root.classList.contains("te-effect")).toBe(false);
    expect(root.querySelector(".te-unit")).toBeNull();
  });

  it("keeps native coloured highlights out of effect-only mode", () => {
    const root = effectRoot("{big}Hello world");
    const prepared = prepare(root, effectDefinition("big"), { tokenLength: "{big}".length, colored: true });
    expect(root.classList.contains("te-effect")).toBe(true);
    expect(root.classList.contains("te-effect-only")).toBe(false);
    prepared.cleanup();
  });

  it("keeps spaces outside inline-block units so text can wrap", () => {
    const root = effectRoot("{ripple}One two");
    const prepared = prepare(root, makeDefinition({ id: "ripple", unit: "grapheme", timing: { duration: 800, stagger: 30 } }), {
      tokenLength: "{ripple}".length,
    });
    const units = Array.from(root.querySelectorAll<HTMLElement>(".te-unit"));
    expect(units.map((unit) => unit.textContent)).toEqual(["O", "n", "e", "t", "w", "o"]);
    expect(root.textContent).toBe("One two");
    expect(Array.from(root.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent === " ")).toBe(true);
    expect(units[0]?.style.getPropertyValue("--te-index")).toBe("0");
    expect(units[5]?.style.getPropertyValue("--te-index")).toBe("5");
    expect(units[5]?.style.getPropertyValue("--te-count")).toBe("6");
    prepared.cleanup();
  });

  it("does not split emoji grapheme clusters", () => {
    const root = effectRoot("{ripple}Hi 👨‍👩‍👧‍👦!");
    const prepared = prepare(root, makeDefinition({ id: "ripple", unit: "grapheme", timing: { duration: 800, stagger: 20 } }), {
      tokenLength: "{ripple}".length,
    });
    const units = Array.from(root.querySelectorAll(".te-unit")).map((unit) => unit.textContent);
    expect(units).toContain("👨‍👩‍👧‍👦");
    expect(units).not.toContain("👨");
    prepared.cleanup();
  });

  it("falls back to words for joining scripts", () => {
    const root = effectRoot("{ripple}مرحبا بالعالم");
    const prepared = prepare(root, makeDefinition({ id: "ripple", unit: "grapheme", timing: { duration: 800, stagger: 20 } }), {
      tokenLength: "{ripple}".length,
    });
    expect(Array.from(root.querySelectorAll(".te-unit")).map((unit) => unit.textContent)).toEqual(["مرحبا", "بالعالم"]);
    prepared.cleanup();
  });

  it("creates hidden decorative slots", () => {
    const root = effectRoot("{sparkle}Make it sparkle");
    const prepared = prepare(
      root,
      makeDefinition({ id: "sparkle", unit: "word", timing: { duration: 900, stagger: 120 }, decorations: 2 }),
      { tokenLength: "{sparkle}".length },
    );
    const decorations = Array.from(root.querySelectorAll(".te-decoration"));
    expect(decorations).toHaveLength(6);
    expect(decorations.every((slot) => slot.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(root.textContent).toBe("Make it sparkle");
    prepared.cleanup();
  });

  it("preserves nested inline markup", () => {
    const root = effectRoot("{shake}Hello ");
    const strong = document.createElement("strong");
    strong.textContent = "brave";
    root.append(strong, document.createTextNode(" world"));
    const prepared = prepare(root, effectDefinition("shake"), { tokenLength: "{shake}".length });
    expect(root.querySelector("strong")?.textContent).toBe("brave");
    expect(root.textContent).toBe("Hello brave world");
    expect(root.querySelectorAll(".te-unit")).toHaveLength(3);
    prepared.cleanup();
    expect(root.querySelector("strong")?.textContent).toBe("brave");
    expect(root.textContent).toBe("{shake}Hello brave world");
  });
});

function prepare(
  root: HTMLElement,
  definition: EffectDefinition,
  options: { tokenLength?: number; colored?: boolean } = {},
) {
  return prepareElementEffect(root, definition, options);
}
