import type { ClientContext } from "./contracts.ts";

/**
 * Finds a way to open DSH's Settings on one page. DSH offers plugins no call for this, but
 * the settings shell registers its live store with its slot entry, and that store has an
 * `openSection` action. Where that is not so, the caller leaves its link out.
 */
export function settingsLink(
  slots: ClientContext["slots"],
  section: string,
): (() => void) | undefined {
  for (const { store } of slots.entries?.("sidebar.settings") ?? []) {
    // Creating a store that is not the shell's would only make an unused copy.
    if (typeof store?.spec?.actions?.["openSection"] !== "function") continue;
    const openSection = store.create().actions?.["openSection"];
    if (openSection !== undefined) return () => openSection(section);
  }
  return undefined;
}
