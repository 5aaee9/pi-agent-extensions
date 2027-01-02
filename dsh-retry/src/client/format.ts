/** Human formatting for retry delays, durations, and clock times. */

/** Compact delay label: `500 ms`, `1.0 s`, `2 m 5 s`. */
export function formatDelay(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "–";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${round1(seconds)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} m ${whole % 60} s`;
}

function round1(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

/** Wall-clock time for a retry row: `HH:MM:SS` in the browser's locale (24h-ish). */
export function formatClock(time: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(time));
  } catch {
    return new Date(time).toLocaleTimeString();
  }
}

/** Whole seconds remaining until `deadline`, never below 1 while active. */
export function secondsLeft(deadline: number, now: number): number {
  return Math.max(1, Math.ceil((deadline - now) / 1000));
}

/** A local date key (`YYYY-MM-DD`) as `sv-SE` formats it natively. */
export function dayKey(time: number): string {
  return new Intl.DateTimeFormat("sv-SE", { dateStyle: "short" }).format(new Date(time));
}

/** Short day label such as `Jan 2` from a `YYYY-MM-DD` key. */
export function formatDay(key: string, locale: string): string {
  const [year, month, day] = key.split("-").map(Number);
  if (!year || !month || !day) return key;
  try {
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(
      new Date(year, month - 1, day),
    );
  } catch {
    return key;
  }
}
