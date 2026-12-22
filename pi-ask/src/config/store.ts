import { randomUUID } from "node:crypto";
import {
  access,
  chmod,
  constants,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { DEFAULT_ASK_CONFIG, normalizeAskConfig, toAskConfigFileV5 } from "./defaults.ts";
import { AskConfigMigrationError, migrateAskConfig } from "./migrate.ts";
import type { AskConfig } from "./schema.ts";

const INVALID_CONFIG_NOTICE =
  "Config was invalid or unsupported. Loaded defaults for this session and left the config file unchanged. Edit the config file or run /reload after fixing it.";
const MIGRATION_FAILED_NOTICE =
  "Config migration failed. Loaded defaults for this session and left the config file unchanged. Edit the config file or run /reload after fixing it.";

export interface AskConfigNotice {
  kind: "error" | "warning" | "success";
  text: string;
}

interface AskConfigLoadResult {
  config: AskConfig;
  notice?: AskConfigNotice;
}

export class AskConfigStore {
  private config?: AskConfig;
  private loadPromise?: Promise<AskConfigLoadResult>;
  private notice?: AskConfigNotice;
  private readonly listeners = new Set<(config: AskConfig) => void>();
  private readonly configPath: string;

  constructor(configPath?: string) {
    this.configPath = configPath ?? getAskConfigPath();
  }

  subscribe(onChange: (config: AskConfig) => void): () => void {
    this.listeners.add(onChange);
    return () => {
      this.listeners.delete(onChange);
    };
  }

  async ensureLoaded(): Promise<AskConfigLoadResult> {
    if (this.config) {
      return { config: this.config, notice: this.notice };
    }
    this.loadPromise ??= this.loadFromDisk();
    const result = await this.loadPromise;
    this.config = result.config;
    this.notice = result.notice;
    this.loadPromise = undefined;
    return result;
  }

  async getConfig(): Promise<AskConfig> {
    return (await this.ensureLoaded()).config;
  }

  async save(config: AskConfig | Partial<AskConfig>): Promise<AskConfig> {
    const normalized = normalizeAskConfig(config);
    const content = `${JSON.stringify(toAskConfigFileV5(normalized), null, 2)}\n`;
    try {
      await mkdir(dirname(this.configPath), { recursive: true });
      await replaceFile(this.configPath, content);
    } catch (error) {
      throw new Error(
        `Unable to save ask config at ${this.configPath}. The file may be read-only or managed outside pi-ask; edit it manually and run /reload. ${formatError(error)}`,
      );
    }
    this.applyNormalizedConfig(normalized);
    return normalized;
  }

  setConfig(config: AskConfig): void {
    this.applyNormalizedConfig(normalizeAskConfig(config));
  }

  private applyNormalizedConfig(config: AskConfig): void {
    this.config = config;
    this.notice = undefined;
    for (const listener of this.listeners) {
      listener(config);
    }
  }

  private async loadFromDisk(): Promise<AskConfigLoadResult> {
    let content: string;
    try {
      content = await readFile(this.configPath, "utf-8");
    } catch (error) {
      if (isMissingFileError(error)) {
        return this.loadMissingConfig();
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      return this.loadDefaultsWithNotice(INVALID_CONFIG_NOTICE);
    }

    try {
      const migrated = migrateAskConfig(parsed);
      return {
        config: migrated.config,
        notice: migrated.notice ? { kind: "error", text: migrated.notice } : undefined,
      };
    } catch (error) {
      if (error instanceof AskConfigMigrationError) {
        return this.loadDefaultsWithNotice(
          error.reason === "migration_failed" ? MIGRATION_FAILED_NOTICE : INVALID_CONFIG_NOTICE,
        );
      }
      throw error;
    }
  }

  private async loadMissingConfig(): Promise<AskConfigLoadResult> {
    const config = normalizeAskConfig(DEFAULT_ASK_CONFIG);
    try {
      await this.save(config);
      return { config };
    } catch (saveError) {
      return {
        config,
        notice: { kind: "warning", text: formatError(saveError) },
      };
    }
  }

  private loadDefaultsWithNotice(text: string): AskConfigLoadResult {
    return {
      config: normalizeAskConfig(DEFAULT_ASK_CONFIG),
      notice: { kind: "error", text },
    };
  }
}

let askConfigStore: AskConfigStore | undefined;

export function getAskConfigStore(): AskConfigStore {
  askConfigStore ??= new AskConfigStore();
  return askConfigStore;
}

export function resetAskConfigStore(): void {
  askConfigStore = undefined;
}

export function getAskConfigPath(): string {
  return join(getAgentDir(), "pi-ask.json");
}

/**
 * Swaps the content in one step, so another Pi process never reads half a file. The rename would
 * also replace a read-only file or a symlink, so those are checked and followed first.
 */
async function replaceFile(path: string, content: string): Promise<void> {
  let target = path;
  let mode: number | undefined;
  try {
    target = await realpath(path);
    await access(target, constants.W_OK);
    const stats = await stat(target);
    mode = stats.mode;
  } catch (error) {
    if (!isMissingFileError(error)) {
      throw error;
    }
  }
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, "utf-8");
    if (mode !== undefined) {
      await chmod(temporary, mode);
    }
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissingFileError(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
}
