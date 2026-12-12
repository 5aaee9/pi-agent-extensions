/**
 * ModelTrace fingerprint core.
 *
 * TypeScript port of `fingerprint-core.mjs` / `fingerprint.py` from
 * https://github.com/xqy2006/ModelTrace (MIT License, Copyright (c) 2026 xqy2006).
 */

const VALUE_MIN = 1;
const VALUE_MAX = 355;
const DIMENSION = VALUE_MAX - VALUE_MIN + 1;
const ALPHA = 0.5;
const TWO_LN2 = 2 * Math.LN2;
const LETTER_RE = /\p{L}/u;

interface SpaceArtifact {
  feature_mean: number[];
  feature_scale: number[];
  nuisance_basis: number[][];
  centroids: number[][];
}

export interface FingerprintBank {
  models: Array<{
    id: string;
    display_name: string;
    family?: string;
    family_name?: string;
    counts: number[];
  }>;
  robust: {
    model_order?: string[];
    hellinger: SpaceArtifact;
    ordered_blocks?: SpaceArtifact & { weight: number; environment_centroids: number[][][] };
  };
  calibration: Record<string, { beta: number; cv_accuracy: number }>;
}

export type AnalysisResult = ReturnType<typeof analyzeGlobalOutputs>;

function flatten(rows: readonly (readonly number[])[], dim: number): Float64Array {
  const flat = new Float64Array(rows.length * dim);
  for (let r = 0; r < rows.length; r++) flat.set(rows[r], r * dim);
  return flat;
}

function prepareSpace(raw: SpaceArtifact) {
  const dim = raw.feature_mean.length;
  return {
    dim,
    mean: Float64Array.from(raw.feature_mean),
    invScale: Float64Array.from(raw.feature_scale, (s) => 1 / s),
    basis: (raw.nuisance_basis ?? []).map((v) => Float64Array.from(v)),
    centroids: flatten(raw.centroids, dim),
  };
}

function prepareBank(bank: FingerprintBank) {
  const modelCount = bank.models.length;
  const rawOb = bank.robust.ordered_blocks;
  const weight = Number(rawOb?.weight || 0);
  const ob =
    rawOb && weight
      ? {
          ...prepareSpace(rawOb),
          weight,
          envCount: rawOb.environment_centroids.length,
          envCentroids: flatten(rawOb.environment_centroids.flat(), rawOb.feature_mean.length),
        }
      : undefined;

  const modelQ = new Float64Array(modelCount * DIMENSION);
  const modelQLogQ = new Float64Array(modelCount);
  const families: Array<{ family: string; name: string }> = [];
  const familyIds = new Map<string, number>();
  const modelFamilyIndex = new Uint16Array(modelCount);

  for (let m = 0; m < modelCount; m++) {
    const { counts, family, family_name } = bank.models[m];
    const famKey = family || "models";
    let famIdx = familyIds.get(famKey);
    if (famIdx === undefined) {
      famIdx = families.length;
      familyIds.set(famKey, famIdx);
      families.push({ family: famKey, name: family_name || famKey });
    }
    modelFamilyIndex[m] = famIdx;

    let total = ALPHA * DIMENSION;
    for (let i = 0; i < DIMENSION; i++) total += counts[i];
    const base = m * DIMENSION;
    let qLogQ = 0;
    for (let i = 0; i < DIMENSION; i++) {
      const qi = (counts[i] + ALPHA) / total;
      modelQ[base + i] = qi;
      qLogQ += qi * Math.log(qi);
    }
    modelQLogQ[m] = qLogQ;
  }

  return {
    hellinger: prepareSpace(bank.robust.hellinger),
    ob,
    modelQ,
    modelQLogQ,
    families,
    modelFamilyIndex,
  };
}

const preparedBanks = new WeakMap<FingerprintBank, ReturnType<typeof prepareBank>>();

/** Extract the longest run of in-range integers, splitting runs when letters intervene. */
export function parseNumbers(text: string): number[] {
  const src = String(text);
  let best: number[] = [];
  let cur: number[] = [];
  let split = false;
  for (let i = 0; i < src.length;) {
    const c = src.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      if (split && cur.length) {
        if (cur.length > best.length) best = cur;
        cur = [];
      }
      split = false;
      let v = 0;
      for (; i < src.length && src.charCodeAt(i) >= 48 && src.charCodeAt(i) <= 57; i++) {
        if (v <= VALUE_MAX) v = v * 10 + src.charCodeAt(i) - 48;
      }
      if (v >= VALUE_MIN && v <= VALUE_MAX) cur.push(v);
      continue;
    }
    if (!split && cur.length) {
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) split = true;
      else if (c >= 128) {
        const cp = src.codePointAt(i)!;
        if (LETTER_RE.test(String.fromCodePoint(cp))) split = true;
        if (cp > 0xffff) i++;
      }
    }
    i++;
  }
  return cur.length > best.length ? cur : best;
}

function standardizeInPlace(values: Float64Array): void {
  const n = values.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += values[i];
  mean /= n;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const diff = values[i] - mean;
    variance += diff * diff;
  }
  const invScale = 1 / Math.max(Math.sqrt(variance / n), 1e-12);
  for (let i = 0; i < n; i++) values[i] = (values[i] - mean) * invScale;
}

function projectAndScore(
  vec: Float64Array,
  space: ReturnType<typeof prepareSpace>,
  modelCount: number,
  out: Float64Array,
): void {
  const { dim, basis, centroids } = space;
  for (let b = 0; b < basis.length; b++) {
    const bv = basis[b];
    let proj = 0;
    for (let i = 0; i < dim; i++) proj += vec[i] * bv[i];
    for (let i = 0; i < dim; i++) vec[i] -= proj * bv[i];
  }
  let sqNorm = 0;
  for (let i = 0; i < dim; i++) sqNorm += vec[i] * vec[i];
  const invNorm = 1 / Math.max(Math.sqrt(sqNorm), 1e-12);
  for (let i = 0; i < dim; i++) vec[i] *= invNorm;
  for (let m = 0; m < modelCount; m++) {
    const base = m * dim;
    let sum = 0;
    for (let i = 0; i < dim; i++) sum += vec[i] * centroids[base + i];
    out[m] = sum;
  }
  standardizeInPlace(out);
}

function fillOrderedBlockFeature(numbers: readonly number[], out: Float64Array): void {
  out.fill(0.5);
  const n = numbers.length;
  let start = 0;
  for (let block = 0; block < 4; block++) {
    const size = (n >> 2) + (block < (n & 3) ? 1 : 0);
    const offset = block * 16;
    for (let i = start; i < start + size; i++) {
      const value = numbers[i];
      out[offset + Math.min(15, Math.floor(((value - 1) / DIMENSION) * 16))] += 1;
      out[64 + (value % 10)] += 1;
    }
    for (let b = 0; b < 16; b++) out[offset + b] = Math.sqrt(out[offset + b] / (size + 8));
    start += size;
  }
  for (let d = 0; d < 10; d++) out[64 + d] = Math.sqrt(out[64 + d] / (n + 5));
}

/** Score raw probe outputs against the unified bank; throws when no output is valid. */
export function analyzeGlobalOutputs(
  outputs: ReadonlyArray<{ text?: string; expected_count?: number; numbers?: readonly number[] }>,
  bank: FingerprintBank,
) {
  let prep = preparedBanks.get(bank);
  if (!prep) preparedBanks.set(bank, (prep = prepareBank(bank)));
  const modelCount = bank.models.length;
  const { hellinger, ob, modelQ, modelQLogQ, families, modelFamilyIndex } = prep;
  const combined = new Float64Array(modelCount);
  const marginal = new Float64Array(modelCount);
  const counts = new Int32Array(DIMENSION);
  const pooled = new Int32Array(DIMENSION);
  const hBuf = new Float64Array(DIMENSION);
  const obBuf = ob && new Float64Array(ob.dim);
  const template = ob && new Float64Array(modelCount);
  const nuisance = ob && new Float64Array(modelCount);
  let validCount = 0;
  let pooledTotal = 0;

  const diagnostics = outputs.map(({ expected_count, text, numbers: preParsed }, index) => {
    const expected = Number(expected_count || 0);
    const numbers = preParsed ?? parseNumbers(text || "");
    const minimum = expected ? Math.max(80, Math.ceil(expected * 0.55)) : 80;
    const accepted = numbers.length >= minimum;
    if (accepted) {
      validCount += 1;
      pooledTotal += numbers.length;
      counts.fill(0);
      for (let i = 0; i < numbers.length; i++) {
        const idx = numbers[i] - VALUE_MIN;
        counts[idx] += 1;
        pooled[idx] += 1;
      }

      const total = numbers.length + ALPHA * DIMENSION;
      for (let i = 0; i < DIMENSION; i++) {
        hBuf[i] =
          (Math.sqrt((counts[i] + ALPHA) / total) - hellinger.mean[i]) * hellinger.invScale[i];
      }
      projectAndScore(hBuf, hellinger, modelCount, marginal);

      if (ob && obBuf && template && nuisance) {
        const { dim, mean, invScale, envCount, envCentroids, weight } = ob;
        fillOrderedBlockFeature(numbers, obBuf);
        for (let i = 0; i < dim; i++) obBuf[i] = (obBuf[i] - mean[i]) * invScale[i];
        template.fill(-Infinity);
        const stride = modelCount * dim;
        for (let e = 0; e < envCount; e++) {
          const envBase = e * stride;
          for (let m = 0; m < modelCount; m++) {
            const base = envBase + m * dim;
            let sum = 0;
            for (let i = 0; i < dim; i++) sum += obBuf[i] * envCentroids[base + i];
            if (sum > template[m]) template[m] = sum;
          }
        }
        standardizeInPlace(template);
        projectAndScore(obBuf, ob, modelCount, nuisance);
        for (let m = 0; m < modelCount; m++) template[m] = 0.5 * (template[m] + nuisance[m]);
        standardizeInPlace(template);
        for (let m = 0; m < modelCount; m++) {
          combined[m] += (1 - weight) * marginal[m] + weight * template[m];
        }
      } else {
        for (let m = 0; m < modelCount; m++) combined[m] += marginal[m];
      }
    }
    return { index, parsed_numbers: numbers.length, minimum_numbers: minimum, accepted };
  });

  if (!validCount) {
    throw new Error("没有可用回答：请粘贴完整数字序列；拒答或严重截断的回答不会计入。");
  }

  const calKey = String(Math.min(validCount, 3));
  const { beta, cv_accuracy } = bank.calibration[calKey];
  let maxScaled = -Infinity;
  for (let m = 0; m < modelCount; m++) {
    combined[m] /= validCount;
    if (beta * combined[m] > maxScaled) maxScaled = beta * combined[m];
  }
  const probs = new Float64Array(modelCount);
  let probTotal = 0;
  for (let m = 0; m < modelCount; m++) {
    probTotal += probs[m] = Math.exp(beta * combined[m] - maxScaled);
  }
  const familyTotals = new Float64Array(families.length);
  for (let m = 0; m < modelCount; m++) {
    familyTotals[modelFamilyIndex[m]] += probs[m] /= probTotal;
  }

  let pLogP = 0;
  for (let i = 0; i < DIMENSION; i++) {
    const pi = pooled[i] / pooledTotal;
    hBuf[i] = pi;
    if (pi) pLogP += pi * Math.log(pi);
  }

  const results = bank.models
    .map((model, m) => {
      const famIdx = modelFamilyIndex[m];
      const qBase = m * DIMENSION;
      let sumMid = 0;
      for (let i = 0; i < DIMENSION; i++) {
        const sum = hBuf[i] + modelQ[qBase + i];
        sumMid += sum * Math.log(sum * 0.5);
      }
      return {
        model: model.id,
        display_name: model.display_name,
        probability: probs[m],
        profile_similarity: 1 - Math.sqrt(Math.max(0, pLogP + modelQLogQ[m] - sumMid) / TWO_LN2),
        score: combined[m],
        family: families[famIdx].family,
        family_name: families[famIdx].name,
        conditional_probability: probs[m] / familyTotals[famIdx],
      };
    })
    .sort((left, right) => right.probability - left.probability);

  const familyProbabilities = families.map(({ family, name }, idx) => ({
    family,
    display_name: name,
    probability: familyTotals[idx],
  }));
  const winning = familyProbabilities.reduce((best, cur) =>
    cur.probability > best.probability ? cur : best,
  );

  return {
    prediction: results[0].model,
    prediction_name: results[0].display_name,
    probability: results[0].probability,
    used_outputs: validCount,
    results,
    diagnostics,
    calibration: { queries: calKey, beta, cv_accuracy },
    family_prediction: winning.family,
    family_prediction_name: winning.display_name,
    family_probability: winning.probability,
    family_probabilities: familyProbabilities,
    method: "统一全局稳健数字指纹",
  };
}
