const UNITS = ["", "K", "M", "B"];

/** `987`, `1.2K`, `40K`. */
export function formatTokens(tokens: number): string {
  let value = Math.round(tokens);
  let unit = 0;
  if (value < 1000) return String(value);
  while (value >= 999.95 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toFixed(1).replace(/\.0$/, "")}${UNITS[unit] ?? ""}`;
}

/** `4.0s`, `4m 12s`, `2h 15m`. */
export function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 59.95) return `${seconds.toFixed(1)}s`;
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${String(minutes)}m ${String(whole % 60)}s`;
  return `${String(Math.floor(minutes / 60))}h ${String(minutes % 60)}m`;
}
