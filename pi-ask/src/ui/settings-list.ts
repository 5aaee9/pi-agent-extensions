import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { DEFAULT_ASK_CONFIG, normalizeAskConfig } from "../config/defaults.ts";
import type { AskConfig } from "../config/schema.ts";
import { type AskConfigNotice, getAskConfigPath, getAskConfigStore } from "../config/store.ts";
import { matchesKeys, renderSettingsFooterKeymaps } from "../constants/keymaps.ts";
import { formatSeconds } from "../text.ts";

interface Theme {
  bg(color: string, text: string): string;
  fg(color: string, text: string): string;
}

interface TuiLike {
  requestRender(): void;
}

interface AskSettingsListOptions {
  configPath: string;
  notice?: AskConfigNotice;
  onClose: () => void;
  onSave: (config: AskConfig) => Promise<AskConfig>;
  savedConfig: AskConfig;
  tui: TuiLike;
}

const DESCRIPTION_LINE_COUNT = 3;
const COMPACT_WIDTH = 40;
const RESET_CONFIRMATION_MS = 2000;
const SETTING_PREFIX_WIDTH = 2;

type SettingSection = "Actions" | "Defaults for future asks" | "Live settings";
type ToggleSettingKey =
  | Exclude<keyof AskConfig["behaviour"], "questionTimeoutSeconds">
  | "notifications.enabled";

type Setting =
  | {
      description: string;
      key: "resetConfig";
      label: string;
      section: SettingSection;
      type: "action";
    }
  | {
      description: string;
      key: "questionTimeoutSeconds";
      label: string;
      section: SettingSection;
      type: "duration";
    }
  | {
      description: string;
      key: ToggleSettingKey;
      label: string;
      section: SettingSection;
      type: "toggle";
    };

/** What the timeout setting steps through; the config file accepts any number of seconds. */
const TIMEOUT_CHOICES = [60, 120, 300, 600, 1800];

const SETTINGS = [
  {
    description: "Auto-submit completed ask flows when no question or option notes were added.",
    key: "autoSubmitWhenAnsweredWithoutNotes",
    section: "Live settings",
    label: "Auto-submit when answered without notes",
    type: "toggle",
  },
  {
    description:
      "Require a second cancel or dismiss action before discarding answered or drafted ask content.",
    key: "confirmDismissWhenDirty",
    section: "Live settings",
    label: "Confirm dismiss when dirty",
    type: "toggle",
  },
  {
    description:
      "Require pressing 1, 2, or 3 twice on the review tab before triggering Submit, Elaborate, or Cancel.",
    key: "doublePressReviewShortcuts",
    section: "Live settings",
    label: "Double-press review shortcuts",
    type: "toggle",
  },
  {
    description: "Emit one external notification when the ask flow opens and waits for input.",
    key: "notifications.enabled",
    section: "Live settings",
    label: "Notifications",
    type: "toggle",
  },
  {
    description: "Show footer keymap hints at the bottom of the ask flow.",
    key: "showFooterHints",
    section: "Live settings",
    label: "Show footer hints",
    type: "toggle",
  },
  {
    description:
      "Default new and replayed ask flows to render single-select questions as multi-select. This is not hot-applied to the current flow; use the type hotkey there.",
    key: "presentSingleAsMulti",
    section: "Defaults for future asks",
    label: "Present single-select as multi-select",
    type: "toggle",
  },
  {
    description:
      "Let the agent continue on its own when nobody touches its form for this long. Any key stops the countdown. Forms with a required question always wait.",
    key: "questionTimeoutSeconds",
    section: "Defaults for future asks",
    label: "Continue without an answer after",
    type: "duration",
  },
  {
    description:
      "Reset behaviour, keymaps, notifications, and extraction settings to defaults. Press twice quickly to confirm.",
    key: "resetConfig",
    section: "Actions",
    label: "Reset config to defaults",
    type: "action",
  },
] as const satisfies readonly Setting[];

export async function showAskSettings(ctx: Pick<ExtensionContext, "mode" | "ui">): Promise<void> {
  if (ctx.mode !== "tui") {
    ctx.ui.notify("/ask-settings requires interactive TUI mode.", "error");
    return;
  }
  const store = getAskConfigStore();
  const { config, notice } = await store.ensureLoaded();
  return ctx.ui.custom<void>(
    (tui, theme, _keybindings, done) =>
      new AskSettingsList(theme, {
        configPath: getAskConfigPath(),
        notice,
        onClose: () => done(),
        onSave: (nextConfig) => store.save(nextConfig),
        savedConfig: config,
        tui,
      }),
    {
      overlay: true,
      overlayOptions: {
        anchor: "center",
        margin: 1,
        maxHeight: "90%",
        minWidth: 26,
        width: 72,
      },
    },
  );
}

export class AskSettingsList {
  private closed = false;
  private config: AskConfig;
  private error?: string;
  private focusIndex = 0;
  private resetConfirmUntil = 0;
  private notice?: AskConfigNotice;
  private readonly configPath: string;
  private readonly onClose: () => void;
  private readonly onSave: (config: AskConfig) => Promise<AskConfig>;
  private readonly theme: Theme;
  private readonly tui: TuiLike;

  constructor(theme: Theme, options: AskSettingsListOptions) {
    this.theme = theme;
    this.config = options.savedConfig;
    this.configPath = options.configPath;
    this.notice = options.notice;
    this.onClose = options.onClose;
    this.onSave = options.onSave;
    this.tui = options.tui;
  }

  handleInput(data: string): void {
    const bindings = this.config.keymaps.settingsModal;
    if (matchesKeys(data, bindings.close)) {
      this.close();
      return;
    }
    if (matchesKeys(data, bindings.previousOption)) {
      this.moveFocus(-1);
      return;
    }
    if (matchesKeys(data, bindings.nextOption)) {
      this.moveFocus(1);
      return;
    }
    if (matchesKeys(data, bindings.toggle)) {
      this.activateSelectedSetting();
    }
  }

  render(width: number): string[] {
    const innerWidth = Math.max(24, width - 2);
    const border = this.theme.fg("muted", "│");
    const horizontal = "─".repeat(innerWidth);
    const frameLine = (content: string) =>
      `${border}${truncateToWidth(content, innerWidth, "…", true)}${border}`;
    const emptyLine = `${border}${" ".repeat(innerWidth)}${border}`;
    const appendWrapped = (content: string, centered = false) => {
      for (const wrapped of wrapTextWithAnsi(content, innerWidth - 2)) {
        lines.push(frameLine(centered ? center(wrapped, innerWidth) : ` ${wrapped}`));
      }
    };

    const lines = [
      this.theme.fg("muted", `╭${horizontal}╮`),
      frameLine(center(this.theme.fg("accent", "@indexyz/pi-ask"), innerWidth)),
      emptyLine,
    ];

    appendWrapped(
      this.theme.fg(
        "muted",
        "Edit this config file to customize keymaps, notifications, and extraction settings:",
      ),
    );
    appendWrapped(this.theme.fg("accent", this.configPath), true);
    lines.push(emptyLine);

    let previousSection: string | undefined;
    for (let index = 0; index < SETTINGS.length; index++) {
      const setting = SETTINGS[index];
      if (setting.section !== previousSection) {
        if (previousSection) {
          lines.push(emptyLine);
        }
        lines.push(frameLine(this.theme.fg("accent", ` ${setting.section}`)));
        previousSection = setting.section;
      }
      for (const settingLine of this.renderSetting(setting, index, innerWidth)) {
        lines.push(frameLine(settingLine));
      }
      if (innerWidth < COMPACT_WIDTH && index < SETTINGS.length - 1) {
        lines.push(emptyLine);
      }
    }

    const selectedSetting = SETTINGS[this.focusIndex];
    if (selectedSetting) {
      lines.push(emptyLine);
      const descriptionLines = wrapTextWithAnsi(
        this.theme.fg("muted", selectedSetting.description),
        innerWidth - 2,
      ).slice(0, DESCRIPTION_LINE_COUNT);
      for (const line of descriptionLines) {
        lines.push(frameLine(` ${line}`));
      }
      for (let index = descriptionLines.length; index < DESCRIPTION_LINE_COUNT; index++) {
        lines.push(emptyLine);
      }
    }

    if (this.notice) {
      lines.push(emptyLine);
      appendWrapped(
        this.theme.fg(this.notice.kind === "success" ? "accent" : "warning", this.notice.text),
      );
    }
    if (this.error) {
      lines.push(emptyLine);
      appendWrapped(this.theme.fg("error", this.error));
    }

    lines.push(emptyLine);
    const footer = renderSettingsFooterKeymaps(this.config);
    if (innerWidth < COMPACT_WIDTH) {
      for (const line of wrapTextWithAnsi(footer, innerWidth - 2)) {
        lines.push(frameLine(this.theme.fg("dim", ` ${line}`)));
      }
    } else {
      appendWrapped(this.theme.fg("dim", footer));
    }

    lines.push(this.theme.fg("muted", `╰${horizontal}╯`));
    return lines.map((line) => truncateToWidth(line, width));
  }

  invalidate(): void {
    // State-driven component; nothing cached across theme changes.
  }

  dispose(): void {
    this.close();
  }

  private renderSetting(setting: Setting, index: number, innerWidth: number): string[] {
    const selected = index === this.focusIndex;
    const valueText =
      setting.type === "action"
        ? Date.now() <= this.resetConfirmUntil
          ? "confirm reset"
          : "reset all"
        : setting.type === "duration"
          ? formatSeconds(this.config.behaviour[setting.key]) || "off"
          : this.getSettingValue(setting.key)
            ? "on"
            : "off";
    const styledValue = selected
      ? this.theme.bg("selectedBg", this.theme.fg("accent", valueText))
      : this.theme.fg("muted", valueText);
    const value = `${this.theme.fg("dim", "[")}${styledValue}${this.theme.fg("dim", "]")}`;

    if (setting.type === "action") {
      return [center(value, innerWidth)];
    }

    const prefix = selected ? this.theme.fg("accent", "❯ ") : "  ";
    const labelWidth = Math.max(1, innerWidth - SETTING_PREFIX_WIDTH - visibleWidth(value) - 2);
    const labelLines = wrapTextWithAnsi(setting.label, labelWidth);
    const firstLabelLine = labelLines[0] ?? "";
    const gap = " ".repeat(Math.max(1, labelWidth - visibleWidth(firstLabelLine) + 1));
    const rendered = [`${prefix}${firstLabelLine}${gap}${value}`];
    for (let lineIndex = 1; lineIndex < labelLines.length; lineIndex++) {
      rendered.push(`  ${labelLines[lineIndex]}`);
    }
    return rendered;
  }

  private getSettingValue(key: ToggleSettingKey): boolean {
    return key === "notifications.enabled"
      ? this.config.notifications.enabled
      : this.config.behaviour[key];
  }

  private moveFocus(delta: 1 | -1): void {
    this.resetConfirmUntil = 0;
    this.focusIndex = (this.focusIndex + delta + SETTINGS.length) % SETTINGS.length;
    this.tui.requestRender();
  }

  private activateSelectedSetting(): void {
    const setting = SETTINGS[this.focusIndex];
    if (!setting) {
      return;
    }
    if (setting.type === "action") {
      if (Date.now() > this.resetConfirmUntil) {
        this.resetConfirmUntil = Date.now() + RESET_CONFIRMATION_MS;
        this.tui.requestRender();
        return;
      }
      this.resetConfirmUntil = 0;
      this.saveConfig(normalizeAskConfig(DEFAULT_ASK_CONFIG));
      return;
    }
    this.resetConfirmUntil = 0;
    if (setting.type === "duration") {
      const current = this.config.behaviour[setting.key];
      const next = TIMEOUT_CHOICES.find((seconds) => seconds > current) ?? 0;
      this.saveConfig({
        ...this.config,
        behaviour: { ...this.config.behaviour, [setting.key]: next },
      });
      this.tui.requestRender();
      return;
    }
    const enabled = !this.getSettingValue(setting.key);
    const nextConfig: AskConfig =
      setting.key === "notifications.enabled"
        ? { ...this.config, notifications: { ...this.config.notifications, enabled } }
        : { ...this.config, behaviour: { ...this.config.behaviour, [setting.key]: enabled } };
    this.saveConfig(nextConfig);
    this.tui.requestRender();
  }

  private saveConfig(nextConfig: AskConfig): void {
    this.error = undefined;
    const previousConfig = this.config;
    this.config = nextConfig;
    this.onSave(nextConfig)
      .then((savedConfig) => {
        this.config = savedConfig;
        this.notice = undefined;
        this.tui.requestRender();
      })
      .catch((error: unknown) => {
        this.config = previousConfig;
        this.error = error instanceof Error ? error.message : String(error);
        this.tui.requestRender();
      });
  }

  private close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.onClose();
  }
}

function center(text: string, width: number): string {
  const padding = Math.max(0, width - visibleWidth(text));
  const left = Math.floor(padding / 2);
  return `${" ".repeat(left)}${text}${" ".repeat(padding - left)}`;
}
