import {
  cloneKeymaps,
  DEFAULT_ASK_KEYMAPS,
  normalizeConfiguredKeymaps,
  normalizeLegacyFlatKeymaps,
} from "../constants/keymaps.ts";
import { normalizeAskConfig } from "./defaults.ts";
import { type AskConfig, isAskConfigFileV5 } from "./schema.ts";

export const CURRENT_ASK_CONFIG_SCHEMA_VERSION = 5;

export class AskConfigMigrationError extends Error {
  readonly reason: "invalid_or_unsupported" | "migration_failed";

  constructor(message: string, reason: "invalid_or_unsupported" | "migration_failed") {
    super(message);
    this.reason = reason;
  }
}

interface VersionedAskConfigFile {
  schemaVersion: number;
  [key: string]: unknown;
}

interface AskConfigMigrationResult {
  config: AskConfig;
  migrated: boolean;
  notice?: string;
}

export function migrateAskConfig(raw: unknown): AskConfigMigrationResult {
  const { config: currentRaw, migrated } = migrateToCurrentVersion(raw);
  if (!isAskConfigFileV5(currentRaw)) {
    throw new AskConfigMigrationError(
      "Config was invalid or unsupported.",
      "invalid_or_unsupported",
    );
  }

  const keymapsResult = normalizeConfiguredKeymaps(currentRaw.keymaps);
  const keymaps = keymapsResult.ok ? keymapsResult.keymaps : cloneKeymaps(DEFAULT_ASK_KEYMAPS);
  const config = normalizeAskConfig(currentRaw, keymaps);

  return {
    config,
    migrated,
    notice: keymapsResult.ok
      ? undefined
      : `${keymapsResult.error} Using default ask keymaps for this session. Edit the config and restart pi or run /reload.`,
  };
}

function migrateToCurrentVersion(raw: unknown): {
  config: VersionedAskConfigFile;
  migrated: boolean;
} {
  if (!(raw && typeof raw === "object")) {
    throw new AskConfigMigrationError(
      "Config was invalid or unsupported.",
      "invalid_or_unsupported",
    );
  }
  const schemaVersion = (raw as { schemaVersion?: unknown }).schemaVersion;
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion)) {
    throw new AskConfigMigrationError(
      "Config was invalid or unsupported.",
      "invalid_or_unsupported",
    );
  }

  let config = raw as VersionedAskConfigFile;
  let migrated = false;

  while (config.schemaVersion < CURRENT_ASK_CONFIG_SCHEMA_VERSION) {
    config = stepMigration(config);
    migrated = true;
  }

  if (config.schemaVersion !== CURRENT_ASK_CONFIG_SCHEMA_VERSION) {
    throw new AskConfigMigrationError(
      "Config was invalid or unsupported.",
      "invalid_or_unsupported",
    );
  }

  return { config, migrated };
}

function stepMigration(config: VersionedAskConfigFile): VersionedAskConfigFile {
  switch (config.schemaVersion) {
    case 1:
      return { ...config, schemaVersion: 2 };
    case 2:
      return {
        ...config,
        notifications: { channels: ["bell"], enabled: true },
        schemaVersion: 3,
      };
    case 3:
      return {
        ...config,
        keymaps: normalizeLegacyFlatKeymaps(config.keymaps) ?? config.keymaps,
        schemaVersion: 4,
      };
    case 4:
      return {
        ...config,
        behaviour: {
          ...(config.behaviour as Record<string, unknown> | undefined),
          presentSingleAsMulti: false,
        },
        keymaps: addV5Keymaps(config.keymaps),
        schemaVersion: 5,
      };
    default:
      throw new AskConfigMigrationError("Config was invalid or unsupported.", "migration_failed");
  }
}

function addV5Keymaps(keymaps: unknown): unknown {
  if (!(keymaps && typeof keymaps === "object" && "main" in keymaps)) {
    return keymaps;
  }
  const current = keymaps as Record<string, unknown>;
  const main = current.main;
  if (!(main && typeof main === "object")) {
    return keymaps;
  }
  return {
    ...current,
    main: {
      ...(main as Record<string, unknown>),
      changeQuestionType: (main as Record<string, unknown>).changeQuestionType ?? ["t"],
    },
  };
}
