import { describe, expect, it } from "vitest";
import { BUILTIN_EFFECTS } from "../src/effects/builtin";
import { SPARKLE_EFFECT } from "../src/effects/sparkle";
import {
  parseImportJson,
  rewriteEffectCssForNewId,
  toBundle,
  toLibraryBundle,
  validateCustomRecord,
  validateEffectDefinition,
  validateScopedCss,
} from "../src/core/validate";
import { makeDefinition } from "./helpers";

describe("effect validation", () => {
  it("accepts all built-in packs and the sparkle fixture", () => {
    expect(new Set(BUILTIN_EFFECTS.map((effect) => effect.id)).size).toBe(8);
    for (const effect of [...BUILTIN_EFFECTS, SPARKLE_EFFECT]) {
      const result = validateEffectDefinition(effect, { allowBuiltinId: true });
      expect(result.errors, effect.id).toEqual([]);
      expect(result.value?.id).toBe(effect.id);
    }
  });

  it("rejects invalid IDs, timings, and built-in shadowing", () => {
    const bad = validateEffectDefinition(makeDefinition({ id: "Not Valid!" }), { allowBuiltinId: false });
    expect(bad.errors.join(" ")).toContain("ID must start");
    const shadow = validateEffectDefinition(makeDefinition({ id: "shake" }), { allowBuiltinId: false });
    expect(shadow.errors.join(" ")).toContain("built-in effect ID");
    const slow = validateEffectDefinition(makeDefinition({ id: "slow", timing: { duration: 99_999 } }));
    expect(slow.errors.join(" ")).toContain("duration");
  });

  it("enforces scoped selectors and namespaced keyframes", () => {
    expect(validateScopedCss(".te-effect .te-unit { animation: te-wiggle 1s both; } @keyframes te-wiggle { to { transform: none; } }")).toEqual([]);
    expect(validateScopedCss("body { color: red; }").join(" ")).toContain('must start with ".te-effect"');
    expect(validateScopedCss("@keyframes wiggle { to { opacity: 0; } }").join(" ")).toContain('must start with "te-"');
    expect(validateScopedCss("@import url(https://example.com/x.css);").join(" ")).toContain("@import is not allowed");
    expect(validateScopedCss('.te-effect { background: url("https://example.com/x.png"); }').join(" ")).toContain("url() is not allowed");
    expect(validateScopedCss('.te-effect { animation: te-x 1s infinite; }').join(" ")).toContain("Infinite animation");
  });

  it("allows media queries containing scoped rules", () => {
    const css = '@media (prefers-reduced-motion: reduce) { .te-effect .te-unit { animation: none; } }';
    expect(validateScopedCss(css)).toEqual([]);
  });

  it("round-trips one effect and a library through bundles", () => {
    const bundle = JSON.stringify(toBundle(SPARKLE_EFFECT));
    const single = parseImportJson(bundle, { allowBuiltinId: true });
    expect(single.errors).toEqual([]);
    expect(single.value?.[0]?.id).toBe("sparkle");
    expect(single.value?.[0]?.decorations).toBe(2);

    const library = JSON.stringify(toLibraryBundle([SPARKLE_EFFECT]));
    const all = parseImportJson(library, { allowBuiltinId: true });
    expect(all.errors).toEqual([]);
    expect(all.value?.[0]?.css).toContain("te-sparkle-pop");
  });

  it("keeps enabled state when validating stored records", () => {
    const record = validateCustomRecord({ ...makeDefinition({ id: "wiggle" }), enabled: false });
    expect(record.value?.enabled).toBe(false);
  });

  it("rewrites effect IDs and keyframe names when duplicating a pack", () => {
    const copy = rewriteEffectCssForNewId(SPARKLE_EFFECT.css, "sparkle-2", "sparkle");
    expect(copy).toContain('data-effect="sparkle-2"');
    expect(copy).toContain("@keyframes te-sparkle-2-pop");
    expect(copy).toContain("animation: te-sparkle-2-pop");
    expect(validateEffectDefinition({ ...SPARKLE_EFFECT, id: "sparkle-2", css: copy })).toEqual({ value: expect.any(Object), errors: [] });
  });

  it("reports malformed JSON clearly", () => {
    expect(parseImportJson("{not json").errors).toEqual(["Import is not valid JSON"]);
  });
});
