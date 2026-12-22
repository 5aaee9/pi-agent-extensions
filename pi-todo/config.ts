import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { isRecord } from "./types.ts";

interface GuidanceFields {
  promptSnippet?: string;
  promptGuidelines?: string[];
}

interface TodoConfig {
  guidance?: GuidanceFields;
  maxWidgetLines?: number;
  collapseKey?: string;
}

const DEFAULT_MAX_WIDGET_LINES = 12;
const DEFAULT_COLLAPSE_KEY = "ctrl+shift+t";
export const COLLAPSE_KEY_OFF = "off";

const PRINTABLE_BASE_KEY = /^[a-z0-9_\-!@#$%^&*()|~`'":;,./<>?[\]{}=\\]$/;
const SPECIAL_KEY =
  /^(?:esc(?:ape)?|enter|return|tab|space|backspace|delete|insert|clear|home|end|page(?:up|down)|up|down|left|right|f(?:[1-9]|1[0-2]))$/;
const MODIFIER_BITS = new Map<string, number>([
  ["ctrl", 1],
  ["shift", 2],
  ["alt", 4],
  ["super", 8],
]);

function readJsonConfig(path: string): TodoConfig | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(parsed) ? (parsed as TodoConfig) : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    console.warn(`[pi-todo] invalid JSON at ${path}; using defaults: ${String(error)}`);
    return {};
  }
}

export function loadConfig(): TodoConfig {
  const home = homedir();
  const legacyPath = join(home, ".config", "rpiv-todo", "config.json");
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const expanded = xdg === "~" ? home : xdg?.startsWith("~/") ? join(home, xdg.slice(2)) : xdg;
  const currentPath =
    expanded && isAbsolute(expanded) ? join(expanded, "rpiv-todo", "config.json") : legacyPath;

  const current = readJsonConfig(currentPath);
  if (current !== undefined) return current;
  return currentPath === legacyPath ? {} : (readJsonConfig(legacyPath) ?? {});
}

/** The panel's row budget; 0 turns the panel off. */
export function getMaxWidgetLines(): number {
  const lines = loadConfig().maxWidgetLines;
  return typeof lines === "number" && (lines === 0 || lines >= 3)
    ? lines
    : DEFAULT_MAX_WIDGET_LINES;
}

function isValidCollapseKeySpec(spec: string): boolean {
  if (!spec || spec.startsWith("+") || spec.endsWith("+") || spec.includes("++")) return false;
  const parts = spec.split("+");
  const base = parts[parts.length - 1];
  let seen = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    const bit = MODIFIER_BITS.get(parts[i]);
    if (bit === undefined || (seen & bit) !== 0) return false;
    seen |= bit;
  }
  return base.length === 1 ? PRINTABLE_BASE_KEY.test(base) : SPECIAL_KEY.test(base);
}

export function resolveCollapseKey(configured: unknown = loadConfig().collapseKey): string {
  const raw = typeof configured === "string" ? configured.trim().toLowerCase() : "";
  if (!raw) return DEFAULT_COLLAPSE_KEY;
  if (raw === COLLAPSE_KEY_OFF) return COLLAPSE_KEY_OFF;
  return isValidCollapseKeySpec(raw) ? raw : DEFAULT_COLLAPSE_KEY;
}

export function validateGuidanceFields(fields: unknown): GuidanceFields {
  if (!isRecord(fields)) return {};
  const result: GuidanceFields = {};
  if (typeof fields.promptSnippet === "string" && fields.promptSnippet.length > 0) {
    result.promptSnippet = fields.promptSnippet;
  }
  if (
    Array.isArray(fields.promptGuidelines) &&
    fields.promptGuidelines.length > 0 &&
    fields.promptGuidelines.every((item) => typeof item === "string" && item.length > 0)
  ) {
    result.promptGuidelines = fields.promptGuidelines;
  }
  return result;
}
