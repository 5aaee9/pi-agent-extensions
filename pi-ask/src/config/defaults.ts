import {
  cloneKeymaps,
  DEFAULT_ASK_KEYMAPS,
  normalizeConfiguredKeymaps,
} from "../constants/keymaps.ts";
import type {
  AskConfig,
  AskConfigFileV5,
  AskConfigKeymaps,
  AskNotificationChannel,
} from "./schema.ts";

const DEFAULT_EXTRACTION_RETRIES = 1;
const MAX_EXTRACTION_RETRIES = 3;
const DEFAULT_EXTRACTION_TIMEOUT_MS = 30_000;
const MAX_QUESTION_TIMEOUT_SECONDS = 24 * 60 * 60;

export const DEFAULT_ASK_CONFIG: AskConfig = {
  answer: {
    extractionModels: [
      { provider: "openai-codex", id: "gpt-5.4-mini" },
      { provider: "github-copilot", id: "gpt-5.4-mini" },
      { provider: "anthropic", id: "claude-haiku-4-5" },
    ],
    extractionRetries: DEFAULT_EXTRACTION_RETRIES,
    extractionTimeoutMs: DEFAULT_EXTRACTION_TIMEOUT_MS,
  },
  behaviour: {
    autoSubmitWhenAnsweredWithoutNotes: false,
    confirmDismissWhenDirty: true,
    doublePressReviewShortcuts: true,
    presentSingleAsMulti: false,
    questionTimeoutSeconds: 0,
    showFooterHints: true,
  },
  keymaps: cloneKeymaps(DEFAULT_ASK_KEYMAPS),
  notifications: {
    channels: ["bell"],
    enabled: true,
  },
};

export function normalizeAskConfig(
  config?: Partial<AskConfigFileV5> | AskConfig,
  resolvedKeymaps?: AskConfigKeymaps,
): AskConfig {
  const defaults = DEFAULT_ASK_CONFIG;
  const answer = config?.answer;
  const behaviour = config?.behaviour;
  const notifications = config?.notifications;

  return {
    answer: {
      extractionModels:
        answer?.extractionModels?.filter(isValidModelPreference) ??
        defaults.answer.extractionModels,
      extractionRetries: clampInteger(
        answer?.extractionRetries,
        0,
        MAX_EXTRACTION_RETRIES,
        DEFAULT_EXTRACTION_RETRIES,
      ),
      extractionTimeoutMs:
        typeof answer?.extractionTimeoutMs === "number" &&
        Number.isFinite(answer.extractionTimeoutMs) &&
        answer.extractionTimeoutMs > 0
          ? answer.extractionTimeoutMs
          : DEFAULT_EXTRACTION_TIMEOUT_MS,
    },
    behaviour: {
      autoSubmitWhenAnsweredWithoutNotes:
        behaviour?.autoSubmitWhenAnsweredWithoutNotes ??
        defaults.behaviour.autoSubmitWhenAnsweredWithoutNotes,
      confirmDismissWhenDirty:
        behaviour?.confirmDismissWhenDirty ?? defaults.behaviour.confirmDismissWhenDirty,
      doublePressReviewShortcuts:
        behaviour?.doublePressReviewShortcuts ?? defaults.behaviour.doublePressReviewShortcuts,
      presentSingleAsMulti:
        behaviour?.presentSingleAsMulti ?? defaults.behaviour.presentSingleAsMulti,
      questionTimeoutSeconds: clampInteger(
        behaviour?.questionTimeoutSeconds,
        0,
        MAX_QUESTION_TIMEOUT_SECONDS,
        defaults.behaviour.questionTimeoutSeconds,
      ),
      showFooterHints: behaviour?.showFooterHints ?? defaults.behaviour.showFooterHints,
    },
    keymaps: resolvedKeymaps ?? mergeKeymaps(config?.keymaps),
    notifications: {
      channels: normalizeNotificationChannels(notifications?.channels),
      enabled: notifications?.enabled ?? defaults.notifications.enabled,
    },
  };
}

export function toAskConfigFileV5(config: AskConfig): AskConfigFileV5 {
  return {
    schemaVersion: 5,
    answer: { ...config.answer },
    behaviour: { ...config.behaviour },
    keymaps: cloneKeymaps(config.keymaps),
    notifications: { ...config.notifications },
  };
}

function mergeKeymaps(keymaps: unknown): AskConfigKeymaps {
  const normalized = normalizeConfiguredKeymaps(keymaps);
  return normalized.ok ? normalized.keymaps : cloneKeymaps(DEFAULT_ASK_KEYMAPS);
}

function normalizeNotificationChannels(channels: unknown): AskNotificationChannel[] {
  if (!Array.isArray(channels)) {
    return DEFAULT_ASK_CONFIG.notifications.channels;
  }
  const normalized = channels.filter(isValidNotificationChannel);
  return normalized.length > 0 ? normalized : DEFAULT_ASK_CONFIG.notifications.channels;
}

function isValidNotificationChannel(value: unknown): value is AskNotificationChannel {
  if (value === "bell" || value === "osc9" || value === "osc777") {
    return true;
  }
  return (
    !!value &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "command" &&
    typeof (value as { command?: unknown }).command === "string" &&
    (value as { command: string }).command.trim().length > 0
  );
}

function isValidModelPreference(value: unknown): value is { id: string; provider: string } {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { id?: unknown }).id === "string" &&
    (value as { id: string }).id.trim().length > 0 &&
    typeof (value as { provider?: unknown }).provider === "string" &&
    (value as { provider: string }).provider.trim().length > 0
  );
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.trunc(value)));
}
