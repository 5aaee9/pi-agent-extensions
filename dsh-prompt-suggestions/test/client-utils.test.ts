/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";

import type { ShortcutsFace } from "../src/client/contracts.ts";
import { findComposer } from "../src/client/ghost.ts";
import { gestureOf, hasCustomBinding, menuOpen } from "../src/client/input.ts";
import { parseSuggestionReply } from "../src/client/query.ts";

function keyEvent(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent("keydown", init);
}

describe("wire reply validation", () => {
  it.each([
    [
      { state: "ready", texts: ["Add a test", "Run it"], more: true },
      { state: "ready", texts: ["Add a test", "Run it"], more: true },
    ],
    [
      { state: "ready", texts: ["Add a test", " ", 3] },
      { state: "ready", texts: ["Add a test"], more: false },
    ],
    [{ state: "pending" }, { state: "pending" }],
    [{ state: "disabled" }, { state: "disabled" }],
    [{ state: "ready", texts: ["   "] }, { state: "none" }],
    [{ state: "ready" }, { state: "none" }],
    [{ state: "weird" }, { state: "none" }],
    ["nope", { state: "none" }],
    [null, { state: "none" }],
  ])("parses %j", (value, expected) => {
    expect(parseSuggestionReply(value)).toEqual(expected);
  });
});

describe("suggestion gesture priority", () => {
  it("acts only on bare Tab, Right Arrow, and Down Arrow", () => {
    expect(gestureOf(keyEvent({ key: "Tab" }))).toEqual({ code: "Tab", action: "accept" });
    expect(gestureOf(keyEvent({ key: "ArrowRight" }))).toEqual({
      code: "ArrowRight",
      action: "accept",
    });
    expect(gestureOf(keyEvent({ key: "ArrowDown" }))).toEqual({
      code: "ArrowDown",
      action: "next",
    });
    expect(gestureOf(keyEvent({ key: "Tab", shiftKey: true }))).toBeUndefined();
    expect(gestureOf(keyEvent({ key: "ArrowDown", ctrlKey: true }))).toBeUndefined();
    expect(gestureOf(keyEvent({ key: "Enter" }))).toBeUndefined();
  });

  it("defers to custom editable and fixed bare bindings only", () => {
    const shortcuts = {
      catalog: {
        getSnapshot: () => [{ binding: { code: "Tab", modifiers: [] } }],
      },
      fixedCatalog: {
        getSnapshot: () => [
          { group: "input", bindings: [{ code: "ArrowRight", modifiers: ["shift"] }] },
          { group: "input", bindings: [{ code: "ArrowRight", modifiers: [] }] },
          { group: "menus", bindings: [{ code: "ArrowDown", modifiers: [] }] },
        ],
      },
    } satisfies ShortcutsFace;
    expect(hasCustomBinding(shortcuts, "Tab")).toBe(true);
    expect(hasCustomBinding(shortcuts, "ArrowRight")).toBe(true);
    expect(hasCustomBinding(shortcuts, "Enter")).toBe(false);
    // The host lists ↓ as menu navigation; no menu is open while a suggestion shows.
    expect(hasCustomBinding(shortcuts, "ArrowDown")).toBe(false);
    expect(hasCustomBinding(undefined, "Tab")).toBe(false);
    expect(
      hasCustomBinding(
        {
          catalog: { getSnapshot: () => [{ binding: { code: "Tab", modifiers: ["shift"] } }] },
        },
        "Tab",
      ),
    ).toBe(false);
  });

  it("detects only visible popups", () => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    expect(menuOpen(document)).toBe(false);
    Object.defineProperty(menu, "offsetParent", { value: document.body });
    document.body.append(menu);
    expect(menuOpen(document)).toBe(true);
    menu.remove();
    expect(menuOpen(document)).toBe(false);
  });
});

describe("composer DOM helpers", () => {
  function build(): { anchor: HTMLElement; placeholder: HTMLElement; card: HTMLElement } {
    document.body.innerHTML = `
      <div data-composer-card>
        <div style="position: relative">
          <div data-composer-placeholder style="position: absolute; top: 4px; left: 8px; right: 8px">Ask</div>
          <div contenteditable="true"></div>
          <span data-anchor></span>
        </div>
      </div>`;
    const card = document.querySelector<HTMLElement>("[data-composer-card]");
    const placeholder = document.querySelector<HTMLElement>("[data-composer-placeholder]");
    const anchor = document.querySelector<HTMLElement>("[data-anchor]");
    if (card === null || placeholder === null || anchor === null)
      throw new Error("fixture missing");
    return { anchor, placeholder, card };
  }

  it("locates the composer around the overlay anchor", () => {
    const { anchor, placeholder } = build();
    expect(findComposer(anchor)).toMatchObject({ placeholder });
    expect(findComposer(null)).toBeUndefined();
    placeholder.remove();
    expect(findComposer(anchor)).toBeUndefined();
  });
});

describe("shared enabled store", () => {
  it("notifies subscribers only on change", async () => {
    const { enabledSnapshot, setEnabled, subscribeEnabled } =
      await import("../src/client/enabled.ts");
    setEnabled(true);
    let notifications = 0;
    const unsubscribe = subscribeEnabled(() => {
      notifications += 1;
    });
    setEnabled(true);
    expect(notifications).toBe(0);
    setEnabled(false);
    expect(notifications).toBe(1);
    expect(enabledSnapshot()).toBe(false);
    unsubscribe();
    setEnabled(true);
    expect(notifications).toBe(1);
  });
});
