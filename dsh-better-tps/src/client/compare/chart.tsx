import { useState, type PointerEvent } from "react";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Point {
  /** `YYYY-MM-DD` */
  readonly day: string;
  readonly value: number;
}

/** Round steps from zero to just above the highest value, three to five of them. */
function ticksUpTo(highest: number): number[] {
  const power = 10 ** Math.floor(Math.log10(highest));
  const step = [0.25, 0.5, 1, 2, 2.5].map((share) => share * power).find((s) => highest / s <= 4);
  const size = step ?? 2.5 * power;
  return Array.from({ length: Math.ceil(highest / size) + 1 }, (_, index) => index * size);
}

const percent = (share: number): string => `${String(share * 100)}%`;

/** One figure per day as a line, with the day under the pointer, or the last one, spelled out. */
export function DailyChart({
  title,
  points,
  firstDay,
  format,
  formatTick,
  dateLocale,
}: {
  title: string;
  points: readonly Point[];
  /** Where the axis starts; the first point's day if that is earlier. */
  firstDay: string;
  format: (value: number) => string;
  formatTick: (value: number) => string;
  dateLocale: string;
}) {
  const [pointed, setPointed] = useState<Point | null>(null);
  const last = points.at(-1);
  const [first] = points;
  if (first === undefined || last === undefined) return null;
  // Days are calendar days, so their distance is counted in UTC, which has no clock changes.
  const start = Math.min(Date.parse(firstDay), Date.parse(first.day));
  const length = Math.max(DAY_MS, Date.parse(last.day) - start);
  const ticks = ticksUpTo(Math.max(...points.map(({ value }) => value)));
  const top = ticks.at(-1) ?? 1;
  const x = ({ day }: Point): number => (Date.parse(day) - start) / length;
  const y = ({ value }: Point): number => value / top;
  const dateFormat = new Intl.DateTimeFormat(dateLocale, {
    timeZone: "UTC",
    month: "numeric",
    day: "numeric",
  });
  const marked = pointed !== null && points.includes(pointed) ? pointed : last;
  const follow = (event: PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = (event.clientX - box.left) / box.width;
    setPointed(points.reduce((a, b) => (Math.abs(x(b) - at) < Math.abs(x(a) - at) ? b : a)));
  };
  const reading = `${dateFormat.format(Date.parse(marked.day))} · ${format(marked.value)}`;
  return (
    <figure className="better-tps-chart">
      <figcaption>
        {title}
        <span>{reading}</span>
      </figcaption>
      <div
        className="better-tps-plot"
        onPointerMove={follow}
        onPointerDown={follow}
        onPointerLeave={() => setPointed(null)}
      >
        {ticks.map((tick) => (
          <span key={tick} className="better-tps-tick" style={{ bottom: percent(tick / top) }}>
            <span>{tick === 0 ? "0" : formatTick(tick)}</span>
          </span>
        ))}
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          <polyline
            points={points.map((point) => `${String(x(point))},${String(1 - y(point))}`).join(" ")}
          />
        </svg>
        <i style={{ left: percent(x(marked)), bottom: percent(y(marked)) }} />
      </div>
      <div className="better-tps-days" aria-hidden>
        {[start, start + length / 2, start + length].map((time) => (
          <span key={time}>{dateFormat.format(time)}</span>
        ))}
      </div>
    </figure>
  );
}
