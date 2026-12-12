import { mkdir, readFile, writeFile } from "node:fs/promises";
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
      await writeFile(this.configPath, content, "utf-8");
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

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissingFileError(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
}
