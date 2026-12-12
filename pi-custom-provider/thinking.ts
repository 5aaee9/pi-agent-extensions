import type { ThinkingLevel, ThinkingLevelMap } from "./types.ts";
import { asRecord, hasKeys, pickField } from "./util.ts";

const LEVEL_ALIASES: readonly (readonly [Exclude<ThinkingLevel, "off">, readonly string[]])[] = [
  ["minimal", ["min", "minimum", "minimal"]],
  ["low", ["low"]],
  ["medium", ["medium", "med"]],
  ["high", ["high"]],
  ["xhigh", ["xhigh", "x-high", "very-high", "very_high"]],
  ["max", ["max", "maximum", "ultra"]],
];
const ALL_THINKING_LEVELS: readonly ThinkingLevel[] = [
  "off",
  ...LEVEL_ALIASES.map(([level]) => level),
];
const THINKING_ALIAS_SET = new Set(LEVEL_ALIASES.flatMap(([, aliases]) => aliases));
const OFF_THINKING_NAMES = ["none", "off", "disabled"] as const;
export const OFF_THINKING_SET: ReadonlySet<string> = new Set(OFF_THINKING_NAMES);

const THINKING_ENTRY_KEYS = ["effort", "level", "name", "value", "id"] as const;
const THINKING_CONTAINER_KEYS = [
  "levels",
  "efforts",
  "supported",
  "supported_levels",
  "supportedLevels",
] as const;
const WHITESPACE_RE = /\s+/g;

const VARIANT_SUFFIX_LEVELS: ReadonlyMap<string, ThinkingLevel> = (() => {
  const map = new Map<string, ThinkingLevel>([
    ["thinking", "high"],
    ["thinking-1m", "high"],
    ["minimal", "minimal"],
    ["none", "off"],
    ["none-priority", "off"],
  ]);
  for (const level of ["low", "medium", "high", "xhigh", "max"] as const) {
    map.set(level, level);
    map.set(`${level}-priority`, level);
    map.set(`${level}-fast`, level);
  }
  return map;
})();

export function variantKey(uid: string): string | null {
  if (VARIANT_SUFFIX_LEVELS.has(uid)) return uid;
  const lastDash = uid.lastIndexOf("-");
  if (lastDash < 0) return null;
  const prevDash = uid.lastIndexOf("-", lastDash - 1);
  if (prevDash >= 0) {
    const twoPart = uid.slice(prevDash + 1);
    if (VARIANT_SUFFIX_LEVELS.has(twoPart)) return twoPart;
  }
  const onePart = uid.slice(lastDash + 1);
  return VARIANT_SUFFIX_LEVELS.has(onePart) ? onePart : null;
}

export function thinkingFromSuffix(suffix: string | null): ThinkingLevel | null {
  return suffix ? (VARIANT_SUFFIX_LEVELS.get(suffix) ?? null) : "high";
}

export function normalizeThinkingName(value: string): string {
  return value.trim().toLowerCase().replace(WHITESPACE_RE, "-");
}

const trimmedString = (value: unknown) =>
  typeof value === "string" ? value.trim() || undefined : undefined;

export function extractThinkingValues(value: unknown): string[] {
  const single = trimmedString(value);
  if (single) return [single];
  if (Array.isArray(value)) {
    const result: string[] = [];
    for (const entry of value) {
      const text =
        trimmedString(entry) ?? pickField(asRecord(entry), THINKING_ENTRY_KEYS, trimmedString);
      if (text) result.push(text);
    }
    return result;
  }
  const record = asRecord(value);
  if (!record) return [];
  for (const key of THINKING_CONTAINER_KEYS) {
    const values = extractThinkingValues(record[key]);
    if (values.length > 0) return values;
  }
  const result: string[] = [];
  for (const [key, entry] of Object.entries(record)) {
    if (entry === true && THINKING_ALIAS_SET.has(normalizeThinkingName(key))) result.push(key);
  }
  return result;
}

export function parseThinkingLevelMap(candidate: unknown): ThinkingLevelMap | undefined {
  const record = asRecord(candidate);
  if (!record) return undefined;
  const result: ThinkingLevelMap = {};
  for (const level of ALL_THINKING_LEVELS) {
    const value = record[level];
    if (value === null || typeof value === "string") result[level] = value;
  }
  return hasKeys(result) ? result : undefined;
}

function firstMapped(values: ReadonlyMap<string, string>, keys: readonly string[]) {
  for (const key of keys) {
    const matched = values.get(key);
    if (matched !== undefined) return matched;
  }
  return undefined;
}

export function mapThinkingLevels(
  reasoning: boolean,
  values: string[] | undefined,
  explicitMap?: ThinkingLevelMap,
): ThinkingLevelMap | undefined {
  if (!reasoning) return undefined;
  if (explicitMap) return explicitMap;

  const normalizedValues = new Map<string, string>();
  for (const value of values ?? []) {
    const normalized = normalizeThinkingName(value);
    if (!normalizedValues.has(normalized)) normalizedValues.set(normalized, value);
  }

  // Without an upstream capability list, only make the disabled state explicit.
  // This prevents Responses from sending an invented `none` effort by default.
  if (normalizedValues.size === 0) return { off: null };

  const map: ThinkingLevelMap = { off: firstMapped(normalizedValues, OFF_THINKING_NAMES) ?? null };
  for (const [level, aliases] of LEVEL_ALIASES) {
    // A provider advertising only `low` normally uses it for Pi's minimal level.
    map[level] =
      firstMapped(normalizedValues, aliases) ??
      (level === "minimal" ? (normalizedValues.get("low") ?? null) : null);
  }
  return map;
}
