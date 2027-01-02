/**
 * Access to Host services this browser half reads and writes through.
 *
 * @module @indexyz/dsh-retry/client/services
 */
import type {
  ClientContext,
  NamespaceView,
  SettingsDescribe,
  SettingsNamespace,
} from "./contracts.ts";
import { NS } from "./contracts.ts";

/** This module's own context, captured when the entry module binds it. */
let pluginCtx: ClientContext | undefined;

export function bindContext(ctx: ClientContext): void {
  pluginCtx = ctx;
}

/**
 * One Remote namespace, read as its own Cordis service. `ctx.get` never throws
 * for a missing service, so a composition without settings still renders.
 */
function clientService<T>(name: string): T | undefined {
  try {
    return pluginCtx?.get<T>(name) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The `settings` Remote namespace face, or `undefined` while it is not mounted. */
export function settingsFace(): SettingsNamespace | undefined {
  const face = clientService<SettingsNamespace>("remote:settings");
  return typeof face?.describe === "function" ? face : undefined;
}

/** The slot cell the settings shell registers its modal and section nav under. */
const SETTINGS_CELL = "sidebar.settings";
const OPEN_SECTION = "openSection";

/**
 * Open the settings modal on one registered section through the settings
 * shell's live store. Returns whether a store was asked.
 */
export function openSettingsSection(section: string): boolean {
  const entries = clientService<ClientContext["slots"]>("slots")?.entries?.(SETTINGS_CELL);
  if (!Array.isArray(entries)) return false;
  for (const entry of entries) {
    const store = entry?.store;
    if (store === undefined || typeof store.create !== "function") continue;
    if (typeof store.spec?.actions?.[OPEN_SECTION] !== "function") continue;
    const open = store.create()?.actions?.[OPEN_SECTION];
    if (typeof open !== "function") continue;
    open(section);
    return true;
  }
  return false;
}

/** Read the bundle row's view out of one describe response. */
export function pickNamespace(value: SettingsDescribe | undefined): NamespaceView | undefined {
  const namespaces = value?.namespaces;
  if (!Array.isArray(namespaces)) return undefined;
  return (
    namespaces.find((view) => view.ns === NS) ??
    namespaces.find((view) => typeof view.ns === "string" && view.ns.endsWith(NS))
  );
}

/**
 * The dialog's "view all in Settings" link: present only where the settings
 * shell exposes its live store with an `openSection` action.
 */
export function effectiveSettingsLink(): (() => void) | undefined {
  const slots = clientService<ClientContext["slots"]>("slots");
  const entries = slots?.entries?.("sidebar.settings");
  if (!Array.isArray(entries)) return undefined;
  for (const entry of entries) {
    const store = entry?.store;
    if (typeof store?.spec?.actions?.["openSection"] !== "function") continue;
    try {
      const open = store.create()?.actions?.["openSection"];
      if (typeof open === "function") return () => open(NS);
    } catch {
      // A store that cannot create an instance is not usable here.
    }
  }
  return undefined;
}

/** Message of an unknown thrown value. */
export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
