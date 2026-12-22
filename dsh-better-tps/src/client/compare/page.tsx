import { useId, useState, type ReactNode } from "react";

import { MIN_SAMPLES, type ModelComparison, type Spread } from "../../shared/comparison.ts";
import type { Translate } from "../contracts.ts";
import { formatDuration } from "../format.ts";
import { Icon } from "../icons.tsx";
import { DailyChart } from "./chart.tsx";
import { startOfDays, useComparison, type Compare, type Period } from "./data.ts";
import { PAGE_STYLES } from "./styles.ts";

type Figure = "tps" | "ttftMs";
type Ranked = ModelComparison & { readonly spread: Spread };

const PERIODS = [
  [7, "days7"],
  [30, "days30"],
  [null, "allTime"],
] as const;

const keyOf = ({ provider, model }: ModelComparison): string => `${provider}/${model}`;

function split(models: readonly ModelComparison[], figure: Figure) {
  const ranked: Ranked[] = [];
  const others: ModelComparison[] = [];
  for (const model of models) {
    const spread = model[figure];
    if (spread === null || spread.count < MIN_SAMPLES) others.push(model);
    else ranked.push({ ...model, spread });
  }
  // The best model comes first: the fastest, or the one that answers soonest.
  const sign = figure === "tps" ? -1 : 1;
  ranked.sort((a, b) => sign * (a.spread.median - b.spread.median));
  others.sort((a, b) => b.requests - a.requests);
  return { ranked, others };
}

const formatOf = (figure: Figure, t: Translate) =>
  figure === "tps"
    ? (value: number) => `${value.toFixed(1)} ${t("perSecond")}`
    : (value: number) => formatDuration(value);

function rangeText(spread: Spread, figure: Figure, t: Translate): string {
  if (figure === "ttftMs") return `${formatDuration(spread.low)} – ${formatDuration(spread.high)}`;
  return `${spread.low.toFixed(0)} – ${spread.high.toFixed(0)} ${t("perSecond")}`;
}

/** `14:20` with "today" or the date before it. */
function lastUsedText(time: number, t: Translate): string {
  const locale = t("dateLocale");
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const day =
    time >= startOfDays(1)
      ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "day")
      : new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(time);
  return `${day} ${clock.format(time)}`;
}

function Details({
  id,
  model,
  figure,
  period,
  t,
}: {
  id: string;
  model: ModelComparison;
  figure: Figure;
  period: Period;
  t: Translate;
}) {
  const other = figure === "tps" ? "ttftMs" : "tps";
  const otherSpread = model[other];
  const speeds = [model.thinkingTps, model.outputTps].filter((value) => value !== null);
  const perTen = Math.round((model.stalls / model.requests) * 100) / 10;
  const facts: (readonly [label: string, value: string | null])[] = [
    [
      t(model.thinkingTps === null ? "answerSpeed" : "thinkingAndAnswer"),
      speeds.length === 0
        ? null
        : `${speeds.map((value) => value.toFixed(1)).join(" / ")} ${t("perSecond")}`,
    ],
    [
      t(other === "tps" ? "usualSpeed" : "usualTtft"),
      otherSpread && rangeText(otherSpread, other, t),
    ],
    [t("pauses"), perTen === 0 ? t("noPauses") : t("pausesPerTen", { count: perTen })],
    [t("lastUsed"), lastUsedText(model.lastUsedAt, t)],
  ];
  const points = model.days.flatMap(({ day, [figure]: value }) =>
    value === null ? [] : [{ day, value }],
  );
  const firstDay =
    period === null
      ? (points[0]?.day ?? "")
      : new Intl.DateTimeFormat("sv-SE", { dateStyle: "short" }).format(startOfDays(period));
  return (
    <div id={id} className="better-tps-details">
      <DailyChart
        title={t(figure === "tps" ? "dailySpeed" : "dailyTtft")}
        points={points}
        firstDay={firstDay}
        format={formatOf(figure, t)}
        formatTick={figure === "tps" ? String : formatDuration}
        dateLocale={t("dateLocale")}
      />
      <dl>
        {facts.map(
          ([label, value]) =>
            value !== null && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}

function ModelRow({
  model,
  scale,
  figure,
  period,
  t,
}: {
  model: Ranked;
  /** The value at the right end of every bar. */
  scale: number;
  figure: Figure;
  period: Period;
  t: Translate;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const { spread } = model;
  const share = (value: number): string => `${String((value / scale) * 100)}%`;
  const other = figure === "tps" ? model.ttftMs : model.tps;
  return (
    <li data-model={keyOf(model)}>
      <div className="better-tps-model">
        <strong>{model.model}</strong>
        <small>{model.provider}</small>
        <span>
          {figure === "tps" ? (
            <>
              {spread.median.toFixed(1)} <small>{t("perSecond")}</small>
            </>
          ) : (
            formatDuration(spread.median)
          )}
        </span>
      </div>
      <div className="better-tps-range" title={`${t("range")}: ${rangeText(spread, figure, t)}`}>
        <b style={{ width: share(spread.median) }} />
        <i style={{ left: share(spread.low), width: share(spread.high - spread.low) }} />
      </div>
      <div className="better-tps-facts">
        {other !== null && (
          <span>
            {t(figure === "tps" ? "firstToken" : "outputSpeed")}{" "}
            <em>{formatOf(figure === "tps" ? "ttftMs" : "tps", t)(other.median)}</em>
          </span>
        )}
        <span>
          {model.requests === 1 ? t("oneRequest") : t("requestCount", { count: model.requests })}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          aria-label={`${t(open ? "hideDetails" : "details")}: ${keyOf(model)}`}
          onClick={() => setOpen(!open)}
        >
          {t(open ? "hideDetails" : "details")}
          <Icon name="expand" />
        </button>
      </div>
      {open && <Details id={detailsId} model={model} figure={figure} period={period} t={t} />}
    </li>
  );
}

function reasonText(model: ModelComparison, figure: Figure, t: Translate): string {
  const count = model[figure]?.count ?? 0;
  if (figure === "tps" && model.bursts > count) return t("arrivesInBursts");
  return t("tooFew", { count, needed: MIN_SAMPLES });
}

/** Every model used on this machine, ranked by how fast it is or how soon it answers. */
export function ModelSpeedPage({ compare, t }: { compare: Compare; t: Translate }) {
  const [figure, setFigure] = useState<Figure>("tps");
  const [period, setPeriod] = useState<Period>(30);
  const { models, status, retry } = useComparison(compare, period);

  const body = (): ReactNode => {
    if (status === "failed") {
      return (
        <p role="alert">
          {t("failed")}{" "}
          <button type="button" onClick={retry}>
            {t("retry")}
          </button>
        </p>
      );
    }
    if (models === null) return <p role="status">{t("loading")}</p>;
    if (models.length === 0) return <p>{t("empty")}</p>;
    const { ranked, others } = split(models, figure);
    const scale = Math.max(...ranked.map(({ spread }) => spread.high)) * 1.05;
    return (
      <>
        {ranked.length > 0 && (
          <>
            <div className="better-tps-key">
              <span>
                <b /> {t("median")}
              </span>
              <span>
                <i /> {t("range")}
              </span>
            </div>
            <ol className="better-tps-card">
              {ranked.map((model) => (
                <ModelRow
                  key={keyOf(model)}
                  model={model}
                  scale={scale}
                  figure={figure}
                  period={period}
                  t={t}
                />
              ))}
            </ol>
          </>
        )}
        {others.length > 0 && (
          <>
            <h3>{t("notComparable")}</h3>
            <ul className="better-tps-card better-tps-others">
              {others.map((model) => (
                <li key={keyOf(model)} data-model={keyOf(model)}>
                  <span>
                    {model.model} <small>{model.provider}</small>
                  </span>
                  <small>{reasonText(model, figure, t)}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </>
    );
  };

  return (
    <section className="better-tps-page" aria-busy={status === "loading"}>
      <style>{PAGE_STYLES}</style>
      <h2>{t("pageTitle")}</h2>
      <p>{t("pageIntro")}</p>
      <div className="better-tps-filters">
        <div role="group" aria-label={t("compareBy")}>
          {(["tps", "ttftMs"] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={figure === name}
              onClick={() => setFigure(name)}
            >
              {t(name === "tps" ? "outputSpeed" : "firstToken")}
            </button>
          ))}
        </div>
        <span className="better-tps-period">
          <select
            aria-label={t("period")}
            value={String(period)}
            onChange={({ target }) =>
              setPeriod(PERIODS.find(([days]) => String(days) === target.value)?.[0] ?? null)
            }
          >
            {PERIODS.map(([days, label]) => (
              <option key={label} value={String(days)}>
                {t(label)}
              </option>
            ))}
          </select>
          <Icon name="expand" />
        </span>
      </div>
      {body()}
    </section>
  );
}
