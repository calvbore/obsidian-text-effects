import { parse, walk, generate, type Atrule, type CssNode, type Rule, type SelectorList } from "css-tree";
import {
  EFFECT_ID_PATTERN,
  MAX_CSS_LENGTH,
  NATIVE_HIGHLIGHT_COLORS,
  isBuiltinId,
  type CustomEffectRecord,
  type EffectBundle,
  type EffectDefinition,
  type EffectLibraryBundle,
  type EffectUnit,
  type ImportBundle,
} from "./types";

export interface ValidationResult<T> {
  value?: T;
  errors: string[];
}

const UNIT_VALUES: EffectUnit[] = ["phrase", "word", "grapheme"];
const ALLOWED_AT_RULES = new Set(["keyframes", "media", "supports"]);

function stringField(value: unknown, label: string, max: number, required = true): { value: string; error?: string } {
  if (typeof value !== "string") {
    return { value: "", error: required ? `${label} is required` : undefined };
  }
  const trimmed = value.trim();
  if (!trimmed && required) return { value: "", error: `${label} is required` };
  if (trimmed.length > max) return { value: trimmed, error: `${label} must be at most ${max} characters` };
  return { value: trimmed };
}

export function validateScopedCss(css: unknown, effectId?: string): string[] {
  const errors: string[] = [];
  if (typeof css !== "string" || !css.trim()) return ["CSS is required"];
  if (css.length > MAX_CSS_LENGTH) return [`CSS must be at most ${MAX_CSS_LENGTH} characters`];

  let ast: CssNode;
  try {
    ast = parse(css, { positions: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [`CSS could not be parsed: ${message}`];
  }

  let keyframeDepth = 0;
  walk(ast, {
    enter(node: CssNode) {
      if (node.type === "Atrule") {
        const atRule = node as Atrule;
        const name = atRule.name.toLowerCase();
        if (!ALLOWED_AT_RULES.has(name)) {
          errors.push(`@${name} is not allowed in effect CSS`);
        }
        if (name === "keyframes") {
          const prelude = atRule.prelude ? generate(atRule.prelude).trim() : "";
          if (!prelude.startsWith("te-")) {
            errors.push(`Keyframes name "${prelude || "(missing)"}" must start with "te-"`);
          }
          if (effectId && prelude && prelude !== `te-${effectId}` && !prelude.startsWith(`te-${effectId}-`)) {
            errors.push(`Keyframes name "${prelude}" must start with "te-${effectId}"`);
          }
          keyframeDepth++;
        }
        return;
      }
      if (node.type === "Rule" && keyframeDepth === 0) {
        const rule = node as Rule;
        if (!rule.prelude || rule.prelude.type !== "SelectorList") {
          errors.push("Effect CSS rules must use a selector");
          return;
        }
        const selectors = (rule.prelude as SelectorList).children;
        selectors.forEach((selector) => {
          if (selector.type !== "Selector") return;
          const first = selector.children.first;
          if (!first || first.type !== "ClassSelector" || first.name !== "te-effect") {
            errors.push(`Selector "${generate(selector)}" must start with ".te-effect"`);
          }
        });
        return;
      }
      if (node.type === "Declaration") {
        const property = node.property.toLowerCase();
        const value = generate(node.value).trim();
        if (/url\s*\(/i.test(value)) errors.push(`url() is not allowed in "${property}"`);
        if (/\binfinite\b/i.test(value)) errors.push(`Infinite animation is not allowed in "${property}"`);
        if (/\bexpression\s*\(/i.test(value) || property.includes("binding")) {
          errors.push(`Unsupported CSS value in "${property}"`);
        }
      }
    },
    leave(node: CssNode) {
      if (node.type === "Atrule" && (node as Atrule).name.toLowerCase() === "keyframes") keyframeDepth--;
    },
  });

  return [...new Set(errors)];
}

export function validateEffectDefinition(
  input: unknown,
  options: { allowBuiltinId?: boolean } = {},
): ValidationResult<EffectDefinition> {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { errors: ["Effect definition must be an object"] };
  const record = input as Record<string, unknown>;

  const idResult = stringField(record.id, "ID", 40);
  const id = idResult.value;
  if (idResult.error) errors.push(idResult.error);
  else if (!EFFECT_ID_PATTERN.test(id)) errors.push("ID must start with a lowercase letter and contain only lowercase letters, digits, and hyphens");
  else if ((NATIVE_HIGHLIGHT_COLORS as readonly string[]).includes(id)) errors.push("ID cannot be a native highlight colour");
  else if (!options.allowBuiltinId && isBuiltinId(id)) errors.push(`"${id}" is a built-in effect ID; choose a different ID`);

  const nameResult = stringField(record.name, "Name", 60);
  if (nameResult.error) errors.push(nameResult.error);
  const descriptionResult = stringField(record.description ?? "", "Description", 500, false);
  if (descriptionResult.error) errors.push(descriptionResult.error);

  const unit = record.unit as EffectUnit;
  if (!UNIT_VALUES.includes(unit)) errors.push('Unit must be "phrase", "word", or "grapheme"');

  const timing = (record.timing && typeof record.timing === "object" ? record.timing : {}) as Record<string, unknown>;
  const duration = timing.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 80 || duration > 10_000) {
    errors.push("Timing duration must be between 80 and 10000 milliseconds");
  }
  const stagger = timing.stagger ?? 0;
  if (typeof stagger !== "number" || !Number.isFinite(stagger) || stagger < 0 || stagger > 1000) {
    errors.push("Timing stagger must be between 0 and 1000 milliseconds");
  }
  const delay = timing.delay ?? 0;
  if (typeof delay !== "number" || !Number.isFinite(delay) || delay < 0 || delay > 5000) {
    errors.push("Timing delay must be between 0 and 5000 milliseconds");
  }

  const decorations = record.decorations ?? 0;
  if (typeof decorations !== "number" || !Number.isInteger(decorations) || decorations < 0 || decorations > 4) {
    errors.push("Decorations must be an integer between 0 and 4");
  }

  errors.push(...validateScopedCss(record.css, id || undefined));

  if (errors.length > 0) return { errors };

  const normalized: EffectDefinition = {
    id,
    name: nameResult.value,
    description: descriptionResult.value,
    unit,
    timing: { duration: duration as number, stagger: stagger as number, delay: delay as number },
    decorations: decorations as number,
    css: (record.css as string).trim(),
  };
  return { value: normalized, errors: [] };
}

export function validateCustomRecord(input: unknown, options: { allowBuiltinId?: boolean } = {}): ValidationResult<CustomEffectRecord> {
  const result = validateEffectDefinition(input, options);
  if (!result.value) return { errors: result.errors };
  const enabled = (input as Record<string, unknown>).enabled;
  return { value: { ...result.value, enabled: enabled !== false }, errors: [] };
}

export function rewriteEffectCssForNewId(css: string, newId: string, oldId?: string): string {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let rewritten = css.replace(/data-effect\s*=\s*["'][^"']+["']/g, `data-effect="${newId}"`);

  const names = new Set<string>();
  for (const match of css.matchAll(/@keyframes\s+([A-Za-z_][\w-]*)/g)) {
    if (match[1]) names.add(match[1]);
  }
  const mapping = new Map<string, string>();
  for (const name of names) {
    let suffix = name;
    if (oldId && name.startsWith(`te-${oldId}`)) suffix = name.slice(`te-${oldId}`.length);
    else if (name.startsWith("te-")) suffix = `-${name.slice(3)}`;
    else suffix = `-${name}`;
    mapping.set(name, `te-${newId}${suffix}`);
  }
  for (const name of [...mapping.keys()].sort((a, b) => b.length - a.length)) {
    const replacement = mapping.get(name) ?? name;
    rewritten = rewritten.replace(new RegExp(`(?<![\\w-])${escape(name)}(?![\\w-])`, "g"), replacement);
  }
  return rewritten;
}

export function toBundle(definition: EffectDefinition): EffectBundle {
  const { css, ...effect } = definition;
  return {
    format: "text-effect",
    version: 1,
    effect: {
      ...effect,
      timing: { ...effect.timing },
      decorations: effect.decorations ?? 0,
    },
    css,
  };
}

export function toLibraryBundle(definitions: EffectDefinition[]): EffectLibraryBundle {
  return {
    format: "text-effect-library",
    version: 1,
    effects: definitions.map((definition) => {
      const bundle = toBundle(definition);
      return { effect: bundle.effect, css: bundle.css };
    }),
  };
}

function parseBundleEntry(entry: unknown, label: string, options: { allowBuiltinId?: boolean }): ValidationResult<EffectDefinition> {
  if (!entry || typeof entry !== "object") return { errors: [`${label}: bundle entry must be an object`] };
  const record = entry as Record<string, unknown>;
  if (record.format !== undefined && record.format !== "text-effect") return { errors: [`${label}: unsupported bundle format`] };
  if (record.version !== undefined && record.version !== 1) return { errors: [`${label}: unsupported bundle version`] };
  const effect = record.effect;
  if (!effect || typeof effect !== "object") return { errors: [`${label}: missing effect metadata`] };
  const result = validateEffectDefinition({ ...(effect as Record<string, unknown>), css: record.css }, options);
  return { value: result.value, errors: result.errors.map((error) => `${label}: ${error}`) };
}

export function parseImportJson(
  text: string,
  options: { allowBuiltinId?: boolean } = {},
): ValidationResult<EffectDefinition[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { errors: ["Import is not valid JSON"] };
  }
  if (Array.isArray(parsed)) {
    const effects: EffectDefinition[] = [];
    const errors: string[] = [];
    parsed.forEach((entry, index) => {
      const result = parseBundleEntry(entry, `Effect ${index + 1}`, options);
      if (result.value) effects.push(result.value);
      errors.push(...result.errors);
    });
    return errors.length ? { errors } : { value: effects, errors: [] };
  }
  if (!parsed || typeof parsed !== "object") return { errors: ["Import must be an effect bundle or library backup"] };
  const record = parsed as Record<string, unknown>;
  if (record.format === "text-effect-library") {
    if (record.version !== 1) return { errors: ["Unsupported library bundle version"] };
    if (!Array.isArray(record.effects)) return { errors: ["Library backup has no effects list"] };
    const effects: EffectDefinition[] = [];
    const errors: string[] = [];
    record.effects.forEach((entry, index) => {
      const bundleEntry = entry && typeof entry === "object" ? { format: "text-effect", version: 1, ...(entry as Record<string, unknown>) } : entry;
      const result = parseBundleEntry(bundleEntry, `Effect ${index + 1}`, options);
      if (result.value) effects.push(result.value);
      errors.push(...result.errors);
    });
    return errors.length ? { errors } : { value: effects, errors: [] };
  }
  const result = parseBundleEntry(parsed, "Effect", options);
  return result.value ? { value: [result.value], errors: [] } : { errors: result.errors };
}

export function parseImportBundle(bundle: ImportBundle | unknown, options: { allowBuiltinId?: boolean } = {}): ValidationResult<EffectDefinition[]> {
  return parseImportJson(JSON.stringify(bundle), options);
}
