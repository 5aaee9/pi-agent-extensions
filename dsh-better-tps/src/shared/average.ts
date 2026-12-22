/** One smoothed average with the number of samples behind it. */
export interface Average {
  readonly count: number;
  readonly value: number;
}

const PLAIN_SAMPLES = 10;
const WEIGHT = 0.1;
const LIMIT = 3;

/**
 * Add one sample. The first ten form a plain mean; later ones are limited to a
 * factor of three and moved in slowly, so one outlier cannot dominate.
 */
export function addSample(average: Average | null, sample: number | null): Average | null {
  if (sample === null || !Number.isFinite(sample) || sample <= 0) return average;
  if (average === null) return { count: 1, value: sample };
  const count = average.count + 1;
  if (average.count < PLAIN_SAMPLES) {
    return { count, value: average.value + (sample - average.value) / count };
  }
  const limited = Math.min(average.value * LIMIT, Math.max(average.value / LIMIT, sample));
  return { count, value: average.value + (limited - average.value) * WEIGHT };
}

/** Provider tokens per estimated token, `null` until a request allowed a sample. */
export interface Ratios {
  readonly output: number | null;
  readonly thinking: number | null;
}

export const NO_RATIOS: Ratios = { output: null, thinking: null };

const RATIO_WEIGHT = 0.3;
const OUTPUT_RANGE = [0.25, 4] as const;
const THINKING_RANGE = [0.25, 100] as const;

function addRatio(
  current: number | null,
  sample: number | null,
  [min, max]: readonly [number, number],
): number | null {
  if (sample === null || !Number.isFinite(sample) || sample <= 0) return current;
  const limited = Math.min(max, Math.max(min, sample));
  return current === null ? limited : current + (limited - current) * RATIO_WEIGHT;
}

/** Move the ratios toward one request's samples. */
export function addRatios(ratios: Ratios, sample: Ratios): Ratios {
  const output = addRatio(ratios.output, sample.output, OUTPUT_RANGE);
  const thinking = addRatio(ratios.thinking, sample.thinking, THINKING_RANGE);
  return output === ratios.output && thinking === ratios.thinking ? ratios : { output, thinking };
}
