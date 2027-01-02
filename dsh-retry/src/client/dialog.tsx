import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { Translate } from "./contracts.ts";
import { formatClock, formatDelay, secondsLeft } from "./format.ts";
import type { RetryEntry, RetryView } from "../shared/view.ts";

/** A ticking clock shared by the rows while any countdown is live. */
function useNow(): () => number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return () => now;
}

/** A row's live countdown while it waits out its scheduled delay. */
function useCountdown(entry: RetryEntry, now: () => number): number {
  const [seconds, setSeconds] = useState(() =>
    secondsLeft(entry.time + entry.delayMs - now(), now()),
  );
  useEffect(() => {
    if (entry.state !== "scheduled") return;
    // Anchor the deadline to this browser's first render of the row: Host event
    // time and Date.now() may belong to different clocks.
    const set = (): void => {
      setSeconds(secondsLeft(entry.time + entry.delayMs - now(), now()));
    };
    const timer = window.setInterval(set, 250);
    return () => window.clearInterval(timer);
  }, [entry.retry, entry.retryId, entry.state, entry.delayMs, entry.time, now]);
  return seconds;
}

function RetryRow({ entry, t, locale }: { entry: RetryEntry; t: Translate; locale: string }) {
  const now = useNow();
  const seconds = useCountdown(entry, now);
  const stateLabel = t(
    entry.state === "scheduled"
      ? "rowStateScheduled"
      : entry.state === "started"
        ? "rowStateStarted"
        : entry.state === "succeeded"
          ? "rowStateSucceeded"
          : entry.state === "failed"
            ? "rowStateFailed"
            : "rowStateCancelled",
  );
  return (
    <li className="retry-row">
      <div className="retry-row-head">
        <strong>{t("rowSchedule", { retry: entry.retry })}</strong>
        <span className="retry-row-code" title={entry.code}>
          {entry.code}
        </span>
        <time>{formatClock(entry.time, locale)}</time>
      </div>
      <p className="retry-row-message" title={entry.message}>
        {entry.message}
      </p>
      <div className="retry-row-meta">
        <span className="retry-chip">{t("rowDelay", { delay: formatDelay(entry.delayMs) })}</span>
        <span className="retry-chip" data-state={entry.state}>
          {entry.state === "scheduled"
            ? `${stateLabel} ${t("rowCountdown", { seconds })}`
            : stateLabel}
        </span>
      </div>
    </li>
  );
}

/** The retry history popover: newest first, each row with its failure reason. */
export function RetryDialog({
  view,
  onClose,
  openSettings,
  anchorName,
  t,
}: {
  readonly view: RetryView;
  readonly onClose: () => void;
  readonly openSettings: (() => void) | undefined;
  readonly anchorName: string;
  readonly t: Translate;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      // Clicks on the pill toggle it themselves; anything else outside closes the dialog.
      if (panel.current?.contains(target)) return;
      const trigger = target instanceof Element ? target.closest("[data-retry-pill]") : null;
      if (trigger !== null) return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onClose]);

  const locale = typeof navigator !== "undefined" ? navigator.language : "en";
  const rows = [...view.entries].reverse();
  return (
    <div
      ref={panel}
      className="retry-dialog"
      role="dialog"
      aria-label={t("dialogTitle")}
      data-retry-dialog
      style={{ positionAnchor: anchorName } as CSSProperties}
    >
      <header>
        <span>{t("dialogTitle")}</span>
        <small>{t("dialogCount", { count: view.entries.length })}</small>
      </header>
      <div className="retry-rule" aria-hidden />
      {rows.length === 0 ? (
        <p className="retry-empty">{t("empty")}</p>
      ) : (
        <ul className="retry-list">
          {rows.map((entry) => (
            <RetryRow key={`${entry.retryId}-${entry.retry}`} entry={entry} t={t} locale={locale} />
          ))}
        </ul>
      )}
      {openSettings !== undefined && (
        <button
          type="button"
          className="retry-open-settings"
          onClick={() => {
            onClose();
            openSettings();
          }}
        >
          {t("openSettings")}
          <span aria-hidden>→</span>
        </button>
      )}
    </div>
  );
}
