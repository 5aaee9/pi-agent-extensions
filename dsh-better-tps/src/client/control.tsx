import { useCallback, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { NO_RATIOS } from "../shared/average.ts";
import type { BetterTpsView } from "../shared/telemetry.ts";
import type { Compare } from "./compare/data.ts";
import type { ChatSettings, DockProps, Observable, SessionsFace, Translate } from "./contracts.ts";
import { Dialog } from "./dialog.tsx";
import { formatDuration } from "./format.ts";
import { Icon } from "./icons.tsx";
import { metricsOf, speedOf, ttftOf, type Comparison } from "./status.ts";
import { STYLES } from "./styles.ts";
import { useLive } from "./use-live.ts";

const NO_VIEW: BetterTpsView = { model: null, turn: null, completed: null, totals: null };

function stateOf(busy: boolean, completed: boolean | null): "busy" | "stopped" | "completed" {
  if (busy) return "busy";
  return completed === false ? "stopped" : "completed";
}

/** A live figure with its average beside it, or the average alone between requests. */
function Compared({
  id,
  label,
  figure: { live, average, burst },
  format,
  name,
  unit,
  t,
}: {
  id: string;
  label: string;
  figure: Comparison;
  format: (value: number) => string;
  name?: string;
  unit?: string;
  t: Translate;
}) {
  const averageFigure: ReactNode = average !== null && (
    <span className="better-tps-average">
      <small>{t("average")}</small>
      {burst && <Icon name="burst" />}
      <span>{format(average.value)}</span>
    </span>
  );
  const liveFigure = live !== null && (
    <strong data-tone={live.tone ?? undefined}>
      {live.value === null ? "–" : format(live.value)}
    </strong>
  );
  return (
    <span className="better-tps-metric" data-field={id} title={label}>
      {name !== undefined && <small>{name}</small>}
      {live === null ? averageFigure || <span>–</span> : liveFigure}
      {unit !== undefined && <small className="better-tps-unit">{unit}</small>}
      {live !== null && averageFigure}
    </span>
  );
}

/** The speed control under the composer. */
export function SpeedControl({
  sessionId,
  useProjection,
  t,
  sessions,
  chatSettings,
  compare,
  openPage,
}: DockProps & {
  readonly sessions: SessionsFace;
  readonly chatSettings: Observable<ChatSettings>;
  readonly compare: Compare;
  readonly openPage: () => (() => void) | undefined;
}) {
  const view = useProjection("betterTps") ?? NO_VIEW;
  const detail = useSyncExternalStore(
    (listener) => chatSettings.subscribe(listener),
    () => chatSettings.getSnapshot().value?.performanceUsage,
  );
  const compact = detail === "compact";
  const live = useLive(sessions, sessionId, view.turn !== null, view.model?.ratios ?? NO_RATIOS);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const root = useRef<HTMLSpanElement>(null);
  const anchorName = `--better-tps-${useId().replaceAll(/[^\w-]/g, "")}`;

  const busy = live.request !== null || view.turn !== null;
  if (!busy && view.totals === null) return null;
  const state = stateOf(busy, view.completed);
  const content = (
    <>
      <Icon name={state} label={t(state)} />
      <span className="better-tps-metrics">
        <Compared
          id="speed"
          label={t("speed")}
          figure={speedOf(view.model, live.request)}
          format={(value) => value.toFixed(1)}
          unit={t("perSecond")}
          t={t}
        />
        <Compared
          id="ttft"
          label={t("ttft")}
          figure={ttftOf(view.model, live.request)}
          format={formatDuration}
          name="TTFT"
          t={t}
        />
        {!compact &&
          metricsOf(view, live, t).map(({ id, label, icon, text }) => (
            <span key={id} className="better-tps-metric" data-field={id} title={label}>
              <Icon name={icon} label={label} />
              <span>{text}</span>
            </span>
          ))}
      </span>
    </>
  );
  return (
    <span
      ref={root}
      className="better-tps"
      data-composer-stat="activity"
      data-state={state}
      style={{ anchorName }}
    >
      <style>{STYLES}</style>
      {compact ? (
        <span className="better-tps-pill">{content}</span>
      ) : (
        <button
          type="button"
          className="better-tps-pill"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {content}
        </button>
      )}
      {open && !compact && (
        <Dialog
          anchor={root}
          anchorName={anchorName}
          view={view}
          live={live}
          onClose={close}
          useProjection={useProjection}
          compare={compare}
          openPage={openPage}
          t={t}
        />
      )}
    </span>
  );
}
