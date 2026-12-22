import type { ReactNode, RefObject } from "react";
import { Fragment, useEffect, useRef } from "react";

import type { BetterTpsView, ModelFigures } from "../shared/telemetry.ts";
import { MIN_SAMPLES } from "../shared/comparison.ts";
import { useComparison, type Compare } from "./compare/data.ts";
import type { DockProps, SessionStats, Translate } from "./contracts.ts";
import { formatDuration, formatTokens } from "./format.ts";
import { Icon, type IconName } from "./icons.tsx";
import { speedOf, ttftOf, type Comparison } from "./status.ts";
import type { LiveReading } from "./use-live.ts";

/** A bar for the live figure with a mark where the average lies. */
function ComparisonBar({ live, average, tone }: { live: number; average: number; tone: string }) {
  const scale = Math.max(live, average) * 1.1;
  return (
    <span className="better-tps-bar" aria-hidden>
      <span data-tone={tone} style={{ width: `${String((live / scale) * 100)}%` }} />
      <i style={{ left: `${String((average / scale) * 100)}%` }} />
    </span>
  );
}

/** One headline figure: live beside its average, or the average alone between requests. */
function Tile({
  icon,
  label,
  figure,
  format,
  unit,
  t,
}: {
  icon: IconName;
  label: string;
  figure: Comparison;
  format: (value: number) => string;
  unit?: string;
  t: Translate;
}) {
  const { live, average } = figure;
  const value = live === null ? (average?.value ?? null) : live.value;
  const caption = (): ReactNode => {
    if (average === null) return t("noAverage");
    if (live !== null) return `${t("average")} ${format(average.value)}`;
    return average.count === 1 ? t("averageOfOne") : t("averageOf", { count: average.count });
  };
  return (
    <div className="better-tps-tile">
      <span className="better-tps-tile-label">
        <Icon name={icon} />
        {label}
      </span>
      <span className="better-tps-tile-value">
        <strong data-tone={live?.tone ?? undefined}>{value === null ? "–" : format(value)}</strong>
        {unit !== undefined && <small>{unit}</small>}
      </span>
      {live?.value != null && average !== null && !figure.burst && (
        <ComparisonBar live={live.value} average={average.value} tone={live.tone ?? "none"} />
      )}
      <small>{caption()}</small>
    </div>
  );
}

type Row = readonly [icon: IconName | null, label: string, value: string | null];

const positive = (value: number, format: (value: number) => string): string | null =>
  value > 0 ? format(value) : null;

function Section({ title, rows }: { title: string; rows: readonly Row[] }) {
  const shown = rows.filter(([, , value]) => value !== null);
  if (shown.length === 0) return null;
  return (
    <section>
      <h4>{title}</h4>
      <dl>
        {shown.map(([icon, label, value]) => (
          <Fragment key={label}>
            <dt>
              {icon !== null && <Icon name={icon} />}
              {label}
            </dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

function requestRows(request: LiveReading["request"], t: Translate): Row[] {
  if (request === null) return [];
  return [
    ["output", t("output"), positive(request.visibleTokens, formatTokens)],
    ["thinking", t("thinking"), positive(request.thinkingTokens ?? 0, formatTokens)],
    ["clock", t("thinkingTime"), positive(request.thinkingMs, formatDuration)],
  ];
}

function sessionRows(
  totals: BetterTpsView["totals"],
  stats: SessionStats | undefined,
  t: Translate,
): Row[] {
  return [
    [null, t("counts"), stats ? `${String(stats.turns)} / ${String(stats.steps)}` : null],
    [null, t("requests"), positive(totals?.requests ?? 0, String)],
    [null, t("llmTime"), positive(stats?.llmMs ?? 0, formatDuration)],
    [null, t("toolTime"), positive(stats?.toolMs ?? 0, formatDuration)],
    [null, t("input"), positive(totals?.inputTokens ?? 0, formatTokens)],
    [null, t("cached"), positive(totals?.cacheReadTokens ?? 0, formatTokens)],
    [null, t("output"), positive(totals?.visibleTokens ?? 0, formatTokens)],
    [null, t("thinking"), positive(totals?.thinkingTokens ?? 0, formatTokens)],
  ];
}

/** From this share on, a speed is worth calling different from the usual one. */
const NOTABLE_CHANGE = 0.1;

/** The model's current speed against its own last 30 days, over all sessions. */
function Usual({
  model,
  speed,
  compare,
  t,
}: {
  model: ModelFigures;
  speed: Comparison;
  compare: Compare;
  t: Translate;
}) {
  const { models } = useComparison(compare, 30);
  const usual = models?.find(
    ({ provider, model: name }) => provider === model.provider && name === model.model,
  )?.tps;
  if (usual == null || usual.count < MIN_SAMPLES || speed.burst) return null;
  const live = speed.live?.value ?? null;
  const current = live ?? speed.average?.value ?? null;
  const change = current === null ? null : current / usual.median - 1;
  const verdict = (): ReactNode => {
    if (change === null) return null;
    if (Math.abs(change) < NOTABLE_CHANGE) return <span>{t("asUsual")}</span>;
    const percent = Math.round(Math.abs(change) * 100);
    const key = change < 0 ? "Slower" : "Faster";
    return (
      <strong data-tone={change < 0 ? "warning" : "good"}>
        {t(live === null ? `session${key}` : `now${key}`, { percent })}
      </strong>
    );
  };
  return (
    <p className="better-tps-usual">
      <span>
        {t("usual")} <span>{`${usual.median.toFixed(1)} ${t("perSecond")}`}</span>
      </span>
      {verdict()}
    </p>
  );
}

/** The figures in detail, above the control that opened it. */
export function Dialog({
  anchor,
  anchorName,
  view,
  live,
  onClose,
  useProjection,
  compare,
  openPage,
  t,
}: Pick<DockProps, "useProjection" | "t"> & {
  readonly anchor: RefObject<HTMLElement | null>;
  readonly anchorName: string;
  readonly view: BetterTpsView;
  readonly live: LiveReading;
  readonly onClose: () => void;
  readonly compare: Compare;
  /** Yields nothing where Settings cannot be opened on a page. */
  readonly openPage: () => (() => void) | undefined;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const stats = useProjection("sessionStats");

  // The top layer keeps the panel clear of the composer, which contains fixed
  // elements. "manual" leaves closing to the listeners below: the browser's own
  // light dismissal would close the panel before a click on the control toggles it.
  useEffect(() => {
    panel.current?.setAttribute("popover", "manual");
    panel.current?.showPopover();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [anchor, onClose]);

  const speed = speedOf(view.model, live.request);
  const open = openPage();
  const burstOnly = speed.burst && speed.live === null;
  return (
    <div
      ref={panel}
      className="better-tps-dialog"
      role="dialog"
      aria-label={t("title")}
      style={{ positionAnchor: anchorName }}
    >
      <header>
        <span>{t("title")}</span>
        {view.model && <small>{`${view.model.provider}/${view.model.model}`}</small>}
      </header>
      <div className="better-tps-tiles">
        <Tile
          icon={burstOnly ? "burst" : "speed"}
          label={t(burstOnly ? "throughput" : "speed")}
          figure={speed}
          format={(value) => value.toFixed(1)}
          unit={t("perSecond")}
          t={t}
        />
        <Tile
          icon="clock"
          label={t(live.request?.started === false ? "waiting" : "ttft")}
          figure={ttftOf(view.model, live.request)}
          format={formatDuration}
          t={t}
        />
      </div>
      {view.model && <Usual model={view.model} speed={speed} compare={compare} t={t} />}
      <Section title={t("request")} rows={requestRows(live.request, t)} />
      <Section title={t("session")} rows={sessionRows(view.totals, stats, t)} />
      {open && (
        <button
          type="button"
          className="better-tps-compare"
          onClick={() => {
            onClose();
            open();
          }}
        >
          {t("compareAll")}
          <Icon name="forward" />
        </button>
      )}
    </div>
  );
}
