import type { Analysis } from "./vendor/lmfpd-sdk/index.js";
import { SDK_VERSION } from "./detector.ts";
import type { Probe, Totals } from "./probe.ts";

export interface TraceEntry {
  model: string;
  elapsedSeconds: number;
  decision: Analysis["decision"];
  report: string;
}

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

function ranking(a: Analysis): string[] {
  if (a.decision === "not_model") return ["序列特征不像语言模型回答，不生成排名。"];
  if (a.decision === "unscorable") return ["有效样本不足，无法评分。"];
  const calibrated =
    a.decision === "scored" &&
    a.probability_status === "reference_calibrated" &&
    a.probability !== null;
  const lines = [`归因结果：${a.prediction_name} · 所属家族：${a.family_prediction_name}`];
  const families = new Map<string, { name: string; total: number }>();
  if (calibrated) {
    for (const item of a.results) {
      const group = families.get(item.family) ?? { name: item.family_name, total: 0 };
      group.total += item.probability ?? 0;
      families.set(item.family, group);
    }
    const sorted = [...families.values()].sort((x, y) => y.total - x.total);
    lines.push(
      `累计概率最高家族：${sorted[0].name} ${pct(sorted[0].total)}`,
      "家族概率：" + sorted.map((f) => f.name + " " + pct(f.total)).join(" · "),
    );
  } else
    lines.push(
      a.decision === "partial"
        ? "仅部分样本有效，无法计算置信度。"
        : "校准不可用，仅显示排名分数。",
    );
  lines.push("", "候选模型");
  for (const [i, item] of a.results.slice(0, 6).entries()) {
    const total = families.get(item.family)?.total;
    const prob = item.probability;
    const score =
      calibrated && prob !== null
        ? pct(prob) + (total ? "（家族内 " + pct(prob / total) + "）" : "")
        : "分数 " + item.score.toFixed(4);
    lines.push(`${i + 1}. ${item.display_name}  ${score}`);
  }
  return lines;
}

export function formatReport(
  a: Analysis,
  probes: Probe[],
  totals: Totals,
  model: string,
  elapsedSeconds: number,
  builtAt: string,
): TraceEntry {
  const report = [
    "模型指纹检测 · 本地评分",
    "待测模型：" + model,
    ...ranking(a),
    "",
    `有效回答 ${a.used_outputs}/${probes.length}` +
      (a.sequence ? " · 序列检查：" + (a.sequence.model_like ? "通过" : "异常") : ""),
    ...probes.map((p, i) => {
      const diag = a.diagnostics[i];
      const state = p.error ?? (diag.accepted ? "有效" : `不足 ${diag.minimum_numbers} 个`);
      return [
        `#${i + 1}`,
        `${p.count}/${p.expected_count}`,
        state + (p.retried ? "（已重试）" : ""),
        `${(p.elapsedMs / 1000).toFixed(1)}s`,
        p.responder ?? "无单独响应标识",
      ].join("  ");
    }),
    `耗时 ${elapsedSeconds}s · 已报告用量 ${totals.tokens} tokens · $${totals.cost.toFixed(6)}`,
    `Dubias SDK ${SDK_VERSION} · ${a.method} · 参考库 ${builtAt}`,
    "仅比较参考库内候选。探针路由可能与对话不同，结果不能证明实际模型身份。",
  ].join("\n");
  return { model, elapsedSeconds, decision: a.decision, report };
}
