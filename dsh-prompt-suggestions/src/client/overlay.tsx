import { useEffect, useRef, useState } from "react";

import type { ConnectionFace, OverlayProps, SettingsFace, ShortcutsFace } from "./contracts.ts";
import { clientService } from "./context.ts";
import type { Translate } from "./dictionary.ts";
import { setEnabled, useEnabled } from "./enabled.ts";
import { createGhost, findComposer, placeGhost } from "./ghost.ts";
import type { GhostElements } from "./ghost.ts";
import { gestureOf, hasCustomBinding, menuOpen } from "./input.ts";
import { awaitSuggestion, leaveSuggestion } from "./query.ts";
import { readSettings } from "./settings-client.ts";

function createWatcherId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Every suggestion fetched for the current reply and the one on screen. */
interface Shown {
  readonly texts: readonly string[];
  readonly index: number;
  /** Whether the Host may still be asked for another. */
  readonly more: boolean;
}

const NOTHING: Shown = { texts: [], index: 0, more: false };

/**
 * Dim next-message suggestion for the resident composer.
 *
 * The slot body is one hidden anchor; the visible row is inert DOM placed over
 * the native placeholder so it shares the editor's exact geometry without
 * touching Lexical. Acceptance inserts into the draft through the public
 * `InputActions` face and never submits. Escape, typing, a popup, attachments,
 * a claimed command, paste and custom bindings of the same keys all win over the
 * suggestion. Down Arrow replaces it with another one.
 * @param props - session identity, composer hooks/actions, and translator.
 * @returns the hidden anchor.
 */
export function SuggestionOverlay({
  sessionId,
  useInput,
  useSession,
  inputActions,
  t,
}: OverlayProps & { readonly t: Translate }): JSX.Element {
  const draft = useInput((state) => state.draft);
  const phase = useInput((state) => state.phase);
  const attachments = useInput((state) => state.attachmentIds);
  const running = useSession((state) => state.running);
  const blank = useSession((state) => state.blank);
  const openState = useSession((state) => state.openState);
  const enabled = useEnabled();
  const [shown, setShown] = useState<Shown>(NOTHING);
  const [asking, setAsking] = useState(false);
  const anotherRef = useRef<AbortController>();
  const lifetimeRef = useRef<AbortController>();
  const watcherRef = useRef<string>();
  const suggestion = shown.texts[shown.index] ?? "";
  const [themeTick, setThemeTick] = useState(0);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const composingRef = useRef(false);
  const [ghost] = useState<GhostElements | undefined>(() =>
    typeof document === "undefined" ? undefined : createGhost(document),
  );
  const connection = clientService<ConnectionFace>("connection");

  const empty = draft === "" && phase === "plain" && attachments.length === 0;
  const eligible = enabled && empty && !running && !blank && openState === "open";
  const visible = eligible && suggestion !== "";

  /** Drop the suggestion, and the request for another one if it is running. */
  const hide = (): void => {
    anotherRef.current?.abort();
    setAsking(false);
    setShown(NOTHING);
  };

  // The Host stays authoritative; this read only mirrors its switch into the
  // shared browser store so the Settings row can hide the overlay immediately.
  useEffect(() => {
    let cancelled = false;
    const face = clientService<SettingsFace>("remote:settings");
    if (face === undefined) return;
    void readSettings(face)
      .then((state) => {
        if (!cancelled && state.found) setEnabled(state.enabled);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => hide, [sessionId]);

  useEffect(() => {
    if (running || !enabled || phase === "submitting") hide();
  }, [running, enabled, phase]);

  // Aborts and unwatches only once this composer can no longer show an answer:
  // the Host cancels an in-flight model call only when no watcher or waiter
  // remains on the session.
  useEffect(() => {
    const controller = new AbortController();
    const watcherId = createWatcherId();
    lifetimeRef.current = controller;
    watcherRef.current = watcherId;
    return () => {
      controller.abort();
      if (connection !== undefined && sessionId !== "") {
        void leaveSuggestion(connection, sessionId, watcherId);
      }
    };
  }, [sessionId, connection, enabled]);

  // Ask as soon as the composer shows the session, whether or not it has started
  // or the draft is empty: the first query marks the session watched, and a reply
  // that ends before that never gets a suggestion. Painting and acceptance stay
  // gated by `eligible`/`visible` below. A completed turn flips `running` back to
  // false and re-runs this effect; an in-flight Host generation answers
  // `pending`, so the loop retries until a terminal answer. An older query may
  // still wait for that generation, so a newer one replaces its answer without
  // aborting it.
  useEffect(() => {
    const lifetime = lifetimeRef.current;
    const watcherId = watcherRef.current;
    if (connection === undefined || !enabled || sessionId === "" || lifetime === undefined) return;
    let latest = true;
    void awaitSuggestion(connection, sessionId, lifetime.signal, false, watcherId).then((reply) => {
      if (reply === undefined || !latest) return;
      if (reply.state === "ready") setShown({ ...reply, index: 0 });
      else if (reply.state === "disabled") setEnabled(false);
      else setShown(NOTHING);
    });
    return () => {
      latest = false;
    };
  }, [sessionId, connection, enabled, running, blank, openState]);

  /**
   * Step to the next suggestion, asking the Host for a new one after the last.
   * Once the Host has no more, or its model repeats itself, the step wraps.
   */
  const next = (): void => {
    if (asking) return;
    const wrapped = (shown.index + 1) % shown.texts.length;
    if (wrapped !== 0 || !shown.more || connection === undefined) {
      setShown({ ...shown, index: wrapped });
      return;
    }
    const controller = new AbortController();
    anotherRef.current = controller;
    setAsking(true);
    void awaitSuggestion(connection, sessionId, controller.signal, true).then((reply) => {
      if (controller.signal.aborted) return;
      setAsking(false);
      if (reply?.state !== "ready") return;
      const grew = reply.texts.length > shown.texts.length;
      setShown({ ...reply, index: grew ? reply.texts.length - 1 : 0 });
    });
  };

  // Repaint over the native placeholder while a suggestion is visible. The
  // placeholder is hidden with `visibility`, so the composer never reflows.
  useEffect(() => {
    if (!visible || ghost === undefined) return;
    const parts = findComposer(anchorRef.current);
    if (parts === undefined) return;
    const cycles = shown.more || shown.texts.length > 1;
    const hint = asking ? "…" : cycles ? "Tab · ↓" : "Tab";
    return placeGhost(ghost, suggestion, hint, parts.placeholder);
  }, [visible, suggestion, shown, asking, ghost, themeTick]);

  // Theme providers can swap tokens without remounting; repaint so the copied
  // placeholder color and geometry follow the new theme.
  useEffect(() => {
    if (!visible || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => setThemeTick((value) => value + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    return () => observer.disconnect();
  }, [visible]);

  // Acceptance and dismissal live on the document capture phase so the composer
  // keymap cannot submit or move the caret first. Every higher-priority owner
  // (open popup, IME, custom binding, a prevented default) passes through.
  useEffect(() => {
    if (!visible) return;
    const accept = (): void => {
      if (inputActions.insertText(suggestion, inputActions.captureInsertion())) hide();
    };
    const onCompositionStart = (): void => {
      composingRef.current = true;
    };
    const onCompositionEnd = (): void => {
      composingRef.current = false;
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (composingRef.current) return;
      const parts = findComposer(anchorRef.current);
      if (parts === undefined) return;
      const target = event.target;
      if (
        !(target instanceof Node) ||
        (target !== parts.editor && !parts.editor.contains(target))
      ) {
        return;
      }
      if (menuOpen(document)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        hide();
        return;
      }
      const gesture = gestureOf(event);
      if (
        gesture === undefined ||
        hasCustomBinding(clientService<ShortcutsFace>("shortcuts"), gesture.code)
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (gesture.action === "accept") accept();
      else next();
    };
    const onPaste = (event: ClipboardEvent): void => {
      const parts = findComposer(anchorRef.current);
      if (parts === undefined) return;
      const target = event.target;
      if (
        !(target instanceof Node) ||
        (target !== parts.editor && !parts.editor.contains(target))
      ) {
        return;
      }
      hide();
    };
    const parts = findComposer(anchorRef.current);
    parts?.editor.addEventListener("compositionstart", onCompositionStart);
    parts?.editor.addEventListener("compositionend", onCompositionEnd);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("paste", onPaste, true);
    return () => {
      parts?.editor.removeEventListener("compositionstart", onCompositionStart);
      parts?.editor.removeEventListener("compositionend", onCompositionEnd);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("paste", onPaste, true);
    };
  }, [visible, shown, asking, inputActions]);

  return (
    <span ref={anchorRef} hidden aria-hidden="true" data-prompt-suggestions-anchor={t("label")} />
  );
}
