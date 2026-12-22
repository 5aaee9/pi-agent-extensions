import { mkdir, open, readFile, rename, rm, rmdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

type Settings = Record<string, unknown>;

const EMPTY: Settings = Object.freeze({});
const USAGE =
  "Usage: /autocompact [300k | 1m | 300000 | 80% | off | default] [--save | --save-provider | --save-global]";
const PERCENT_RE = /^(\d+(?:\.\d+)?)%$/;
const TOKEN_LIMIT_RE = /^(\d+(?:\.\d+)?)([km]?)$/i;
const WHITESPACE_RE = /\s+/;
const UNITS: Record<string, number> = { k: 1_000, m: 1_000_000 };
const NUMBER_FORMAT = new Intl.NumberFormat("en-US");
const SAVE_FLAGS = {
  "--save": "model",
  "--save-provider": "provider",
  "--save-global": "global",
} as const;
const CAP_SOURCES = ["provider", "global"] as const;
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const LOCK_STALE_MS = 10_000;
const LOCK_ATTEMPTS = 25;
const LOCK_DELAY_MS = 20;

/** A threshold or cap: an absolute token count or a share of the model's context window. */
export type LimitValue =
  | { readonly kind: "tokens"; readonly tokens: number }
  | { readonly kind: "percent"; readonly percent: number };

export type SaveDestination =
  | { readonly target: "model"; readonly key: string }
  | { readonly target: "provider"; readonly provider: string }
  | { readonly target: "global" };

/** What writes compaction summaries; an absent field means the session's own. */
export interface SummaryChoice {
  readonly model?: { readonly provider: string; readonly id: string };
  readonly thinkingLevel?: (typeof THINKING_LEVELS)[number];
}

type LimitSource = "session" | "model" | "provider" | "global" | "window";

type AutocompactCommand =
  | { readonly kind: "status" | "off" | "default" }
  | {
      readonly kind: "limit";
      readonly value: LimitValue;
      readonly save: SaveDestination["target"] | null;
    };

export const formatCount = (value: number): string => NUMBER_FORMAT.format(value);

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;

const ignoreNotFound = (error: unknown): undefined => {
  if (errorCode(error) !== "ENOENT") throw error;
};

function object(value: unknown, label: string): Settings {
  if (value === undefined) return EMPTY;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Settings;
}

/** Command form: `300k`, `0.3m`, `300000`, or `80%`. */
export function parseLimit(input: string): LimitValue {
  const text = input.trim();
  const pct = PERCENT_RE.exec(text);
  if (pct) {
    const percent = Number(pct[1]);
    if (!(percent > 0 && percent <= 100)) {
      throw new Error("Percentage must be greater than 0% and at most 100%");
    }
    return { kind: "percent", percent };
  }
  const match = TOKEN_LIMIT_RE.exec(text);
  if (!match) throw new Error(USAGE);
  const tokens = Number(match[1]) * (UNITS[match[2].toLowerCase()] ?? 1);
  if (!Number.isSafeInteger(tokens) || tokens <= 0) {
    throw new Error("Threshold must be a positive safe integer number of tokens");
  }
  return { kind: "tokens", tokens };
}

/** Settings form: a positive integer token count or a `"<n>%"` string. */
export function limitFromSettings(value: unknown, label: string): LimitValue {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return { kind: "tokens", tokens: value };
  }
  const match = typeof value === "string" ? PERCENT_RE.exec(value) : null;
  const percent = match ? Number(match[1]) : 0;
  if (percent > 0 && percent <= 100) return { kind: "percent", percent };
  throw new Error(
    `Invalid ${label}: expected a positive integer token count or a percentage such as "80%"`,
  );
}

export function resolveLimit(value: LimitValue, contextWindow: number): number {
  return value.kind === "tokens" ? value.tokens : Math.floor((contextWindow * value.percent) / 100);
}

/** The lowest of the threshold (session override, else model limit), the provider
 * and global caps, and the context window. Ties keep the more specific level. */
export function effectiveLimit(
  levels: {
    readonly session?: LimitValue | null;
    readonly model?: LimitValue;
    readonly provider?: LimitValue;
    readonly global?: LimitValue;
  },
  contextWindow: number,
): { readonly tokens: number; readonly source: LimitSource } | undefined {
  if (levels.session === null) return undefined;
  const primary = levels.session ?? levels.model;
  let tokens = primary ? resolveLimit(primary, contextWindow) : Number.POSITIVE_INFINITY;
  let source: LimitSource | undefined = primary
    ? levels.session
      ? "session"
      : "model"
    : undefined;
  for (const cap of CAP_SOURCES) {
    const value = levels[cap];
    if (!value) continue;
    const resolved = resolveLimit(value, contextWindow);
    if (resolved < tokens) {
      tokens = resolved;
      source = cap;
    }
  }
  if (!source) return undefined;
  return contextWindow < tokens ? { tokens: contextWindow, source: "window" } : { tokens, source };
}

/** Why an effective threshold cannot drive plugin compaction, or undefined when it can. */
export function unusableReason(
  tokens: number,
  contextWindow: number,
  keepRecentTokens: number,
): string | undefined {
  if (tokens <= keepRecentTokens) {
    return `${formatCount(tokens)} tokens does not exceed keepRecentTokens (${formatCount(keepRecentTokens)})`;
  }
  if (tokens >= contextWindow) {
    return `${formatCount(tokens)} tokens is not below the context window (${formatCount(contextWindow)})`;
  }
  return undefined;
}

function tokenValue(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative safe integer`);
  }
  return value;
}

export function effectiveCompaction(global: Settings, project: Settings, modelKey: string) {
  const g = object(global.compaction, "compaction");
  const p = object(project.compaction, "project compaction");
  const gm = object(object(g.modelOverrides, "modelOverrides")[modelKey], "model override");
  const pm = object(object(p.modelOverrides, "modelOverrides")[modelKey], "project model override");
  const pick = (field: string, fallback: number) => {
    const a = tokenValue(pm[field], field);
    const b = tokenValue(gm[field], field);
    const c = tokenValue(p[field], field);
    const d = tokenValue(g[field], field);
    return a ?? b ?? c ?? d ?? fallback;
  };
  return {
    enabled: (p.enabled ?? g.enabled ?? true) !== false,
    reserveTokens: pick("reserveTokens", 16384),
    keepRecentTokens: pick("keepRecentTokens", 20000),
  };
}

export function validateLimit(limit: number, contextWindow: number, keepRecentTokens: number) {
  if (!Number.isSafeInteger(limit) || limit <= keepRecentTokens) {
    throw new Error(
      `Threshold must be an integer greater than keepRecentTokens (${keepRecentTokens})`,
    );
  }
  if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0 || limit >= contextWindow) {
    throw new Error(`Threshold must be less than the model context window (${contextWindow})`);
  }
}

/** Optional user defaults: `modelLimits`, `providerLimits`, and `globalLimit`. */
export function defaultLimits(settings: Settings) {
  const config = object(settings.piAutocompact, "piAutocompact");
  const entries = (field: string, valid: (key: string) => boolean) => {
    const map = new Map<string, LimitValue>();
    for (const [key, value] of Object.entries(object(config[field], `piAutocompact.${field}`))) {
      if (!valid(key)) throw new Error(`Invalid piAutocompact.${field} entry: ${key}`);
      map.set(key, limitFromSettings(value, `piAutocompact.${field} entry ${key}`));
    }
    return map;
  };
  return {
    models: entries("modelLimits", (key) => key.includes("/")),
    providers: entries("providerLimits", (key) => key.length > 0 && !key.includes("/")),
    global:
      config.globalLimit === undefined
        ? undefined
        : limitFromSettings(config.globalLimit, "piAutocompact.globalLimit"),
  };
}

/** Optional user settings `summaryModel` (`"provider/model-id"`) and `summaryThinkingLevel`. */
export function summaryChoice(settings: Settings): SummaryChoice {
  const { summaryModel, summaryThinkingLevel } = object(settings.piAutocompact, "piAutocompact");
  const choice: { -readonly [K in keyof SummaryChoice]: SummaryChoice[K] } = {};
  if (summaryModel !== undefined) {
    // Model IDs may contain slashes; provider names may not.
    const match = typeof summaryModel === "string" ? /^([^/]+)\/(.+)$/.exec(summaryModel) : null;
    if (!match) throw new Error('Invalid piAutocompact.summaryModel: expected "provider/model-id"');
    choice.model = { provider: match[1], id: match[2] };
  }
  if (summaryThinkingLevel !== undefined) {
    choice.thinkingLevel = THINKING_LEVELS.find((level) => level === summaryThinkingLevel);
    if (!choice.thinkingLevel) {
      throw new Error(
        `Invalid piAutocompact.summaryThinkingLevel: expected ${THINKING_LEVELS.join(", ")}`,
      );
    }
  }
  return choice;
}

export async function readSettings(path: string): Promise<Settings> {
  const text = await readFile(path, "utf8").catch(ignoreNotFound);
  return text === undefined ? {} : object(JSON.parse(text), path);
}

export function parseAutocompactCommand(input: string): AutocompactCommand {
  const trimmed = input.trim();
  if (!trimmed) return { kind: "status" };
  let flag: keyof typeof SAVE_FLAGS | undefined;
  const words: string[] = [];
  for (const token of trimmed.split(WHITESPACE_RE)) {
    const lower = token.toLowerCase();
    if (Object.hasOwn(SAVE_FLAGS, lower)) {
      if (flag === lower) throw new Error(`${flag} may be given once. ${USAGE}`);
      if (flag) {
        throw new Error(
          `Only one of --save, --save-provider, --save-global may be given. ${USAGE}`,
        );
      }
      flag = lower as keyof typeof SAVE_FLAGS;
    } else if (token.startsWith("-")) {
      throw new Error(`Unknown option: ${token}. ${USAGE}`);
    } else {
      words.push(token);
    }
  }
  const missing = () =>
    new Error(`${flag} requires a threshold, for example /autocompact 300k ${flag}`);
  if (words.length !== 1) throw flag ? missing() : new Error(USAGE);
  const word = words[0].toLowerCase();
  if (word === "off" || word === "default") {
    if (flag) throw missing();
    return { kind: word };
  }
  return { kind: "limit", value: parseLimit(word), save: flag ? SAVE_FLAGS[flag] : null };
}

/** Merge one limit into settings without mutating the input. */
function withLimit(settings: Settings, dest: SaveDestination, value: LimitValue): Settings {
  const stored = value.kind === "tokens" ? value.tokens : `${value.percent}%`;
  limitFromSettings(stored, "limit");
  const config = object(settings.piAutocompact, "piAutocompact");
  if (dest.target === "global") {
    return { ...settings, piAutocompact: { ...config, globalLimit: stored } };
  }
  const isModel = dest.target === "model";
  const key = isModel ? dest.key : dest.provider;
  if (isModel ? !key.includes("/") : !key || key.includes("/")) {
    throw new Error(`Invalid ${isModel ? "model key" : "provider"}: ${key}`);
  }
  const field = isModel ? "modelLimits" : "providerLimits";
  return {
    ...settings,
    piAutocompact: {
      ...config,
      [field]: { ...object(config[field], `piAutocompact.${field}`), [key]: stored },
    },
  };
}

async function tryLock(lockPath: string): Promise<boolean> {
  try {
    await mkdir(lockPath);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  }
}

// Same directory lock Pi's settings manager takes via proper-lockfile: an empty
// `<settings.json>.lock` directory. Holding it across the read-merge-rename keeps
// a concurrent Pi save from dropping `piAutocompact` or this write from dropping
// keys Pi added after our last read.
async function acquireSettingsLock(lockPath: string): Promise<void> {
  for (let attempt = 1; attempt <= LOCK_ATTEMPTS; attempt++) {
    if (await tryLock(lockPath)) return;
    const info = await stat(lockPath).catch(ignoreNotFound);
    if (!info || Date.now() - info.mtimeMs >= LOCK_STALE_MS) {
      if (info) await rmdir(lockPath).catch(ignoreNotFound);
      if (await tryLock(lockPath)) return;
    }
    if (attempt < LOCK_ATTEMPTS) await delay(LOCK_DELAY_MS);
  }
  throw new Error("Could not save autocompact settings because the settings file is locked");
}

async function writeLimit(path: string, dest: SaveDestination, value: LimitValue): Promise<void> {
  const target = resolve(path);
  await mkdir(dirname(target), { recursive: true });
  const lockPath = `${target}.lock`;
  await acquireSettingsLock(lockPath);
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    const info = await stat(target).catch(ignoreNotFound);
    const mode = info ? info.mode & 0o777 : undefined;
    const next = withLimit(await readSettings(target), dest, value);
    const file = await open(temporary, "wx", mode ?? 0o666);
    try {
      await file.writeFile(JSON.stringify(next, null, 2));
      if (mode !== undefined) await file.chmod(mode);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
    await rmdir(lockPath).catch(() => undefined);
  }
}

let saveQueue: Promise<unknown> = Promise.resolve();

/** Merge one limit into the user settings file. Saves run one at a time. */
export function saveLimit(path: string, dest: SaveDestination, value: LimitValue): Promise<void> {
  const save = saveQueue.then(() => writeLimit(path, dest, value));
  saveQueue = save.catch(() => undefined);
  return save;
}
