import type { ShortcutsFace } from "./contracts.ts";

/**
 * Whether a popup owns Tab/arrow input right now.
 *
 * Slash-command, mention and model menus are open overlays; they must keep
 * their keyboard navigation ahead of suggestion acceptance.
 * @param doc - the page document.
 * @returns true when an open menu/listbox is visible.
 */
export function menuOpen(doc: Document): boolean {
  const elements = doc.querySelectorAll<HTMLElement>(
    '[role="listbox"], [role="menu"], [data-trigger-menu]',
  );
  return [...elements].some(
    (element) => element.offsetParent !== null || element.getClientRects().length > 0,
  );
}

/**
 * Whether the user assigned a bare suggestion key to another command.
 *
 * Editable and fixed shortcut rows are both consulted, because either may own
 * a physical combination. A binding with modifiers does not conflict with the
 * bare keys used here, and neither does a menu's key: `menuOpen` already
 * leaves the keyboard to an open menu.
 * @param shortcuts - the optional client shortcut registry.
 * @param code - physical `KeyboardEvent.code` of the candidate key.
 * @returns true when another action reserves the bare key.
 */
export function hasCustomBinding(shortcuts: ShortcutsFace | undefined, code: string): boolean {
  const bare = (binding: {
    readonly code: string;
    readonly modifiers: readonly string[];
  }): boolean => binding.code === code && binding.modifiers.length === 0;
  for (const entry of shortcuts?.catalog?.getSnapshot() ?? []) {
    if (entry.binding !== null && bare(entry.binding)) return true;
  }
  for (const entry of shortcuts?.fixedCatalog?.getSnapshot() ?? []) {
    if (entry.group !== "menus" && entry.bindings.some(bare)) return true;
  }
  return false;
}

/** What each bare key does while a suggestion is visible. */
const GESTURES: Readonly<Record<string, "accept" | "next">> = {
  Tab: "accept",
  ArrowRight: "accept",
  ArrowDown: "next",
};

/**
 * Read one suggestion gesture.
 * @param event - composer keydown.
 * @returns the physical code and what it does, or undefined when this is not a
 *   bare suggestion key.
 */
export function gestureOf(
  event: KeyboardEvent,
): { readonly code: string; readonly action: "accept" | "next" } | undefined {
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return undefined;
  const action = GESTURES[event.key];
  return action === undefined ? undefined : { code: event.key, action };
}
