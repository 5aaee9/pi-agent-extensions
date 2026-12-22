import { matchesKey, parseKey } from "@earendil-works/pi-tui";
import type { AskConfig, AskConfigKeymaps } from "../config/schema.ts";

type KeyId = Parameters<typeof matchesKey>[1];
type AskKeymapContext = keyof AskConfigKeymaps;
type ModifierName = (typeof MODIFIER_ORDER)[number];

type FooterKeymapContext = "default" | "multi" | "submit" | "input" | "note" | "cancelReason";

const MODIFIER_ORDER = ["ctrl", "shift", "alt", "super"] as const;
const BASE_KEY_PATTERN = /^(?:[a-z0-9`\-=[\]\\;'.,/!@#$%^&*()_+|~{}:<>?]|f(?:[1-9]|1[0-2]))$/;
const KNOWN_SPECIAL_KEYS = new Set([
  "esc",
  "enter",
  "tab",
  "space",
  "backspace",
  "delete",
  "insert",
  "clear",
  "home",
  "end",
  "pageUp",
  "pageDown",
  "up",
  "down",
  "left",
  "right",
]);
const RESERVED_BINDINGS = new Set(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);

const ARROW_LABELS: Record<string, string> = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
};

const MODIFIER_ALIASES: Record<string, ModifierName> = {
  ctrl: "ctrl",
  control: "ctrl",
  ctl: "ctrl",
  shift: "shift",
  alt: "alt",
  option: "alt",
  super: "super",
  cmd: "super",
  command: "super",
  meta: "super",
  win: "super",
  windows: "super",
};

const BASE_KEY_ALIASES: Record<string, string> = {
  escape: "esc",
  return: "enter",
  spacebar: "space",
  del: "delete",
  ins: "insert",
  pgup: "pageUp",
  pageup: "pageUp",
  pgdown: "pageDown",
  pagedown: "pageDown",
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
};

/** Actions a file may leave out or turn off, with the contexts their keys must not clash with. */
const OPTIONAL_ACTIONS = [
  { context: "global", action: "collapse", clashes: ["global", "main", "editor", "noteEditor"] },
  { context: "main", action: "skipQuestion", clashes: ["global", "main"] },
  { context: "main", action: "cancelWithReason", clashes: ["global", "main"] },
] as const;

export const DEFAULT_ASK_KEYMAPS: AskConfigKeymaps = {
  global: {
    collapse: ["ctrl+]"],
    dismiss: ["ctrl+c"],
    settings: ["?"],
  },
  main: {
    confirm: ["enter"],
    cancel: ["esc"],
    cancelWithReason: ["c"],
    changeQuestionType: ["t"],
    skipQuestion: ["s"],
    toggle: ["space"],
    nextTab: ["tab", "right"],
    previousTab: ["shift+tab", "left"],
    nextOption: ["down"],
    previousOption: ["up"],
    optionNote: ["n"],
    questionNote: ["shift+n"],
  },
  editor: {
    submit: ["enter"],
    close: ["esc"],
    nextTabWhenEmpty: ["tab", "right"],
    previousTabWhenEmpty: ["shift+tab", "left"],
    nextOptionWhenEmpty: ["down"],
    previousOptionWhenEmpty: ["up"],
  },
  noteEditor: {
    save: ["enter"],
    close: ["esc"],
    nextTabWhenEmpty: ["tab", "right"],
    previousTabWhenEmpty: ["shift+tab", "left"],
    nextOptionWhenEmpty: ["down"],
    previousOptionWhenEmpty: ["up"],
  },
  settingsModal: {
    close: ["esc", "ctrl+c", "?"],
    nextOption: ["down"],
    previousOption: ["up"],
    toggle: ["enter", "space"],
  },
};

function formatKeybindingLabel(key: string): string {
  const arrow = ARROW_LABELS[key];
  if (arrow) {
    return arrow;
  }
  return key
    .split("+")
    .map((part) => {
      if (part.length <= 1) {
        return part.toUpperCase();
      }
      if (part === "pageUp" || part === "pageDown") {
        return part;
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join("+");
}

function formatBindingLabel(keys: readonly string[]): string {
  return keys.map(formatKeybindingLabel).join(" / ");
}

export function matchesKeys(data: string, keys: readonly string[]): boolean {
  for (const key of keys) {
    if (matchesKey(data, key as KeyId)) {
      return true;
    }
  }
  return false;
}

export function matchesDigitShortcut(data: string): number | null {
  const key = parseKey(data);
  return key !== undefined && key.length === 1 && key >= "1" && key <= "9" ? Number(key) : null;
}

export function renderFooterKeymaps(config: AskConfig, context: FooterKeymapContext): string {
  const { global, main, editor, noteEditor } = config.keymaps;
  const collapse =
    global.collapse.length > 0 ? ` · ${formatBindingLabel(global.collapse)} collapse` : "";
  const settings = `${formatBindingLabel(global.settings)} settings${collapse}`;
  const skip =
    main.skipQuestion.length > 0 ? ` · ${formatBindingLabel(main.skipQuestion)} skip` : "";
  const reason =
    main.cancelWithReason.length > 0
      ? ` · ${formatBindingLabel(main.cancelWithReason)} cancel with reason`
      : "";

  switch (context) {
    case "input":
      return ` ${formatBindingLabel(editor.submit)} submit · ${formatBindingLabel(editor.close)} close · ${settings}`;
    case "note":
      return ` ${formatBindingLabel(noteEditor.save)} save · ${formatBindingLabel(noteEditor.close)} close · ${settings}`;
    case "cancelReason":
      return ` ${formatBindingLabel(editor.submit)} cancel the form · ${formatBindingLabel(editor.close)} back · ${settings}`;
    case "submit":
      return ` 1..9 hotkeys · ${formatBindingLabel(main.confirm)} confirm · ${formatBindingLabel(main.cancel)} cancel${reason} · ${settings}`;
    case "multi":
      return ` ${formatBindingLabel(main.toggle)} toggle · ${main.changeQuestionType.join(" / ")} question type · ${formatBindingLabel(main.confirm)} continue${skip} · ${formatBindingLabel(main.optionNote)}/${formatBindingLabel(main.questionNote)} note · ${formatBindingLabel(main.cancel)} dismiss${reason} · ${settings}`;
    case "default":
      return ` ${main.changeQuestionType.join(" / ")} question type · ${formatBindingLabel(main.confirm)} confirm${skip} · ${formatBindingLabel(main.optionNote)}/${formatBindingLabel(main.questionNote)} note · ${formatBindingLabel(main.cancel)} dismiss${reason} · ${settings}`;
  }
}

export function renderExpandHint(config: AskConfig): string {
  return `${formatBindingLabel(config.keymaps.global.collapse)} expand`;
}

export function renderSettingsFooterKeymaps(config: AskConfig): string {
  const { toggle, close } = config.keymaps.settingsModal;
  return `${formatBindingLabel(toggle)} to change · ${formatBindingLabel(close)} to close`;
}

export function cloneKeymaps(keymaps: AskConfigKeymaps): AskConfigKeymaps {
  const cloned = {} as Record<string, Record<string, string[]>>;
  for (const [context, actions] of Object.entries(keymaps)) {
    const clonedActions: Record<string, string[]> = {};
    for (const [action, keys] of Object.entries(actions as Record<string, readonly string[]>)) {
      clonedActions[action] = [...keys];
    }
    cloned[context] = clonedActions;
  }
  return cloned as unknown as AskConfigKeymaps;
}

export function normalizeConfiguredKeymaps(
  keymaps: unknown,
): { ok: true; keymaps: AskConfigKeymaps } | { ok: false; error: string } {
  const candidate = normalizeLegacyFlatKeymaps(keymaps) ?? keymaps;
  if (!candidate) {
    return { ok: true, keymaps: cloneKeymaps(DEFAULT_ASK_KEYMAPS) };
  }
  if (typeof candidate !== "object") {
    return { ok: false, error: "Keymaps must be an object." };
  }

  const normalized = {} as AskConfigKeymaps;
  for (const context of Object.keys(DEFAULT_ASK_KEYMAPS) as AskKeymapContext[]) {
    const rawContext = (candidate as Record<string, unknown>)[context];
    if (!(rawContext && typeof rawContext === "object")) {
      return { ok: false, error: `Missing keymap context ${context}.` };
    }
    const contextResult = normalizeContextKeymaps(context, rawContext as Record<string, unknown>);
    if (!contextResult.ok) {
      return contextResult;
    }
    normalized[context] = contextResult.keymaps as never;
  }
  for (const { context, action, clashes } of OPTIONAL_ACTIONS) {
    const configured = (candidate as Record<string, Record<string, unknown>>)[context]?.[action];
    if (configured === undefined) {
      const actions: Record<string, string[]> = normalized[context];
      actions[action] = unboundKeys(
        clashes.map((clash) => normalized[clash]),
        DEFAULT_ASK_KEYMAPS[context] as Record<string, string[]>,
        action,
      );
    }
  }

  const globalDuplicate = validateCrossContextConflicts(normalized);
  return globalDuplicate
    ? { ok: false, error: globalDuplicate }
    : { ok: true, keymaps: normalized };
}

/** Files written before an action existed keep their own use of its default key. */
function unboundKeys(
  contexts: ReadonlyArray<Record<string, string[]>>,
  defaults: Record<string, string[]>,
  action: string,
): string[] {
  const bound = new Set(contexts.flatMap((actions) => Object.values(actions).flat()));
  return (defaults[action] ?? []).filter((key) => !bound.has(key));
}

function isOptionalAction(context: AskKeymapContext, action: string): boolean {
  return OPTIONAL_ACTIONS.some(
    (optional) => optional.context === context && optional.action === action,
  );
}

function normalizeContextKeymaps(
  context: AskKeymapContext,
  rawContext: Record<string, unknown>,
): { ok: true; keymaps: Record<string, string[]> } | { ok: false; error: string } {
  const defaults = DEFAULT_ASK_KEYMAPS[context] as Record<string, readonly string[]>;
  const normalized: Record<string, string[]> = {};
  const seen = new Map<string, string>();

  for (const action of Object.keys(defaults)) {
    const rawValue = rawContext[action];
    if (isOptionalAction(context, action) && (rawValue === undefined || isEmptyList(rawValue))) {
      normalized[action] = [];
      continue;
    }
    if (rawValue === undefined) {
      return { ok: false, error: `Missing keymap for ${context}.${action}.` };
    }
    const parsed = normalizeBindingList(rawValue);
    if (!parsed.ok) {
      return { ok: false, error: `Invalid keymap for ${context}.${action}: ${parsed.error}` };
    }
    for (const key of parsed.keys) {
      if (RESERVED_BINDINGS.has(key)) {
        return {
          ok: false,
          error: `Reserved keymap for ${context}.${action}: ${formatKeybindingLabel(key)}.`,
        };
      }
      const existing = seen.get(key);
      if (existing) {
        return {
          ok: false,
          error: `Duplicate keymap ${formatKeybindingLabel(key)} for ${context}.${existing} and ${context}.${action}.`,
        };
      }
      seen.set(key, action);
    }
    normalized[action] = parsed.keys;
  }

  return { ok: true, keymaps: normalized };
}

function isEmptyList(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

function normalizeBindingList(
  rawValue: unknown,
): { ok: true; keys: string[] } | { ok: false; error: string } {
  const rawKeys = typeof rawValue === "string" ? [rawValue] : rawValue;
  if (!Array.isArray(rawKeys)) {
    return { ok: false, error: "binding must be a string or array of strings" };
  }
  if (rawKeys.length === 0) {
    return { ok: false, error: "empty binding list" };
  }
  const keys: string[] = [];
  for (const rawKey of rawKeys) {
    if (typeof rawKey !== "string") {
      return { ok: false, error: "binding list must contain only strings" };
    }
    const parsed = normalizeKeyId(rawKey);
    if (!parsed.ok) {
      return parsed;
    }
    if (!keys.includes(parsed.keyId)) {
      keys.push(parsed.keyId);
    }
  }
  return { ok: true, keys };
}

function validateCrossContextConflicts(keymaps: AskConfigKeymaps): string | undefined {
  const globalSeen = new Map<string, string>();
  for (const [action, keys] of Object.entries(keymaps.global)) {
    for (const key of keys) {
      globalSeen.set(key, `global.${action}`);
    }
  }

  for (const context of ["main", "editor", "noteEditor"] as const) {
    for (const [action, keys] of Object.entries(keymaps[context])) {
      for (const key of keys) {
        const existing = globalSeen.get(key);
        if (existing) {
          return `Duplicate global keymap ${formatKeybindingLabel(key)} for ${existing} and ${context}.${action}.`;
        }
      }
    }
  }
  return;
}

/** Leaves the optional actions out, so that they yield to whatever keys the file already uses. */
export function normalizeLegacyFlatKeymaps(
  keymaps: unknown,
): Record<string, Record<string, string[]>> | undefined {
  if (!(keymaps && typeof keymaps === "object") || "main" in keymaps || "global" in keymaps) {
    return;
  }
  const raw = keymaps as Record<string, unknown>;
  const defaults = cloneKeymaps(DEFAULT_ASK_KEYMAPS);
  const coerce = (value: unknown, fallback: string[]) =>
    typeof value === "string" ? [value] : fallback;

  const legacy: Record<string, Record<string, string[]>> = {
    ...defaults,
    global: { ...defaults.global, dismiss: coerce(raw.dismiss, defaults.global.dismiss) },
    main: {
      ...defaults.main,
      confirm: coerce(raw.confirm, defaults.main.confirm),
      cancel: coerce(raw.cancel, defaults.main.cancel),
      toggle: coerce(raw.toggle, defaults.main.toggle),
      optionNote: coerce(raw.optionNote, defaults.main.optionNote),
      questionNote: coerce(raw.questionNote, defaults.main.questionNote),
    },
    editor: {
      ...defaults.editor,
      submit: coerce(raw.confirm, defaults.editor.submit),
      close: coerce(raw.cancel, defaults.editor.close),
    },
    noteEditor: {
      ...defaults.noteEditor,
      save: coerce(raw.confirm, defaults.noteEditor.save),
      close: coerce(raw.cancel, defaults.noteEditor.close),
    },
  };
  for (const { context, action } of OPTIONAL_ACTIONS) {
    delete legacy[context]?.[action];
  }
  return legacy;
}

function normalizeKeyId(
  rawKey: string,
): { ok: true; keyId: string } | { ok: false; error: string } {
  const normalizedInput = rawKey.trim();
  if (!normalizedInput) {
    return { ok: false, error: "empty binding" };
  }

  const parts = normalizedInput
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const basePart = parts.pop();
  if (!basePart) {
    return { ok: false, error: "empty binding" };
  }

  const modifiers = new Set<ModifierName>();
  for (const part of parts) {
    const modifier = MODIFIER_ALIASES[part];
    if (!modifier) {
      return { ok: false, error: `unsupported modifier ${part}` };
    }
    modifiers.add(modifier);
  }

  const aliased = BASE_KEY_ALIASES[basePart] ?? basePart;
  if (!(BASE_KEY_PATTERN.test(aliased) || KNOWN_SPECIAL_KEYS.has(aliased))) {
    return { ok: false, error: `unsupported key ${basePart}` };
  }

  const ordered: string[] = MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier));
  ordered.push(aliased);
  return { ok: true, keyId: ordered.join("+") };
}
