import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getPackageDir,
  type ExtensionAPI,
  type ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";

import { generateChallenges, type Challenge } from "./challenges.ts";
import {
  analyzeGlobalOutputs,
  parseNumbers,
  type AnalysisResult,
  type FingerprintBank,
} from "./fingerprint.ts";
import { recordProbeUsage, USAGE_FLAG } from "./probe-usage.ts";

const PROBE_USAGE_PATH = fileURLToPath(new URL("./probe-usage.ts", import.meta.url));
const BANK_URL = new URL("./data/unified_bank.json", import.meta.url);
const PROBE_COUNT = 3;
const PROBE_TIMEOUT_MS = 10 * 60 * 1000;
const PROBE_MAX_OUTPUT_BYTES = 1024 * 1024;
const MESSAGE_TYPE = "model-trace";

let bankPromise: Promise<FingerprintBank> | undefined;
let defaultInvocation: { command: string; prefix: string[] } | undefined;

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;

function loadBank(): Promise<FingerprintBank> {
  return (bankPromise ??= readFile(BANK_URL, "utf8")
    .then((raw) => JSON.parse(raw) as FingerprintBank)
    .catch((error) => {
      bankPromise = undefined;
      throw error;
    }));
}

function resolveDefaultInvocation(): { command: string; prefix: string[] } {
  if (defaultInvocation) return defaultInvocation;
  const dir = getPackageDir();
  const manifest = join(dir, "package.json");
  const binPi = existsSync(manifest)
    ? (JSON.parse(readFileSync(manifest, "utf8")) as { bin?: { pi?: string } }).bin?.pi
    : undefined;
  const cliPath = typeof binPi === "string" ? join(dir, binPi) : undefined;
  if (cliPath && existsSync(cliPath)) {
    return (defaultInvocation = { command: process.execPath, prefix: [cliPath] });
  }
  // Standalone Pi binaries do not have an on-disk JavaScript entry point.
  if (!/^(node|bun)(\.exe)?$/i.test(basename(process.execPath))) {
    return (defaultInvocation = { command: process.execPath, prefix: [] });
  }
  throw new Error("Cannot locate the current Pi CLI; set PI_MODEL_TRACE_BIN explicitly");
}

interface ProbeResult {
  challenge: Challenge;
  numbers: number[];
  error?: string;
}

function formatReport(analysis: AnalysisResult, probes: ProbeResult[], label: string): string {
  return [
    "## ModelTrace 模型归因",
    "",
    `**待测模型**: \`${label}\``,
    `**归因结果**: **${analysis.prediction_name}** (${pct(analysis.probability)}) · 家族 **${analysis.family_prediction_name}** (${pct(analysis.family_probability)})`,
    "",
    "### 家族概率",
    ...analysis.family_probabilities.map((f) => `- ${f.display_name}: ${pct(f.probability)}`),
    "",
    `### 候选模型 Top ${Math.min(6, analysis.results.length)}`,
    ...analysis.results
      .slice(0, 6)
      .map(
        (item) =>
          `- ${item.display_name}: ${pct(item.probability)} (家族内 ${pct(item.conditional_probability)}, 分布相似度 ${item.profile_similarity.toFixed(3)})`,
      ),
    "",
    "### 探针",
    ...probes.map(({ challenge, numbers, error }, index) => {
      const diag = analysis.diagnostics[index];
      const status = error
        ? `失败: ${error}`
        : diag?.accepted
          ? `${diag.parsed_numbers} 个数字 (要求 ≥${diag.minimum_numbers})`
          : `无效: 仅 ${numbers.length} 个数字 (要求 ≥${diag?.minimum_numbers ?? "-"})`;
      return `- ${challenge.id}: ${status}`;
    }),
    "",
    `有效回答 ${analysis.used_outputs}/${probes.length} · 校准 β=${analysis.calibration.beta.toFixed(2)} (CV 准确率 ${pct(analysis.calibration.cv_accuracy)})`,
    "",
    "> 结果为当前指纹库内的闭集概率，仅供参考。未收录模型会被归到最相似的现有候选；系统提示词差异也可能造成偏差。",
  ].join("\n");
}

function resolveTarget(
  args: string,
  ctx: ExtensionCommandContext,
): { label: string } | { error: string } {
  const query = args.trim();
  if (!query) {
    return ctx.model
      ? { label: `${ctx.model.provider}/${ctx.model.id}` }
      : { error: "No model selected. Usage: /model-trace [provider/model]" };
  }
  const slash = query.indexOf("/");
  const direct =
    slash !== -1
      ? ctx.modelRegistry.find(query.slice(0, slash), query.slice(slash + 1))
      : undefined;
  if (direct) return { label: `${direct.provider}/${direct.id}` };
  const candidates = ctx.modelRegistry.getAvailable().filter((model) => model.id === query);
  if (candidates.length === 1) return { label: `${candidates[0].provider}/${candidates[0].id}` };
  if (candidates.length > 1) {
    return {
      error: `Ambiguous model "${query}": ${candidates.map((m) => `${m.provider}/${m.id}`).join(", ")}`,
    };
  }
  return { error: `Unknown model "${query}". Usage: /model-trace [provider/model]` };
}

async function executeTrace(
  pi: ExtensionAPI,
  label: string,
  ctx: ExtensionCommandContext,
  signal: AbortSignal,
): Promise<void> {
  const startedAt = Date.now();
  await ctx.waitForIdle();
  if (signal.aborted) return;

  const pendingBank = loadBank();
  const challenges = generateChallenges(PROBE_COUNT);
  const override = process.env.PI_MODEL_TRACE_BIN;
  const { command, prefix } = override
    ? { command: override, prefix: [] }
    : resolveDefaultInvocation();
  const baseArgs = [...prefix, "-p", "--no-session", "--no-tools", "-a", "--model", label];
  if (ctx.thinkingLevel) baseArgs.push("--thinking", ctx.thinkingLevel);
  const recordUsage = typeof pi.appendUsage === "function";

  /** Run one challenge in an isolated non-persisted pi session with tools disabled. */
  const runProbe = async (challenge: Challenge): Promise<ProbeResult> => {
    if (signal.aborted) return { challenge, numbers: [], error: "probe cancelled" };
    const marker = recordUsage ? `[model-trace:${randomUUID()}]` : undefined;
    const probeArgs = marker
      ? [...baseArgs, "-e", PROBE_USAGE_PATH, `--${USAGE_FLAG}`, marker, challenge.prompt]
      : [...baseArgs, challenge.prompt];
    const res = await pi.exec(command, probeArgs, {
      cwd: ctx.cwd,
      signal,
      timeout: PROBE_TIMEOUT_MS,
      maxBuffer: PROBE_MAX_OUTPUT_BYTES,
    });
    const stderr =
      marker && !signal.aborted ? recordProbeUsage(pi, res.stderr, marker) : res.stderr;
    const trimmed = res.stdout.trim();
    const error = signal.aborted
      ? "probe cancelled"
      : res.truncated
        ? "probe exceeded 1 MiB output limit"
        : res.killed
          ? "probe timed out"
          : res.code !== 0
            ? `probe exited ${res.code}: ${stderr.trim().slice(-300) || "no stderr"}`
            : !trimmed
              ? "empty response"
              : undefined;
    // A failed or truncated sequence is not a completed model response.
    return { challenge, numbers: error ? [] : parseNumbers(trimmed), ...(error && { error }) };
  };

  ctx.ui.notify(
    `ModelTrace: probing ${label} with ${PROBE_COUNT} independent no-session probes…`,
    "info",
  );
  ctx.ui.setStatus(MESSAGE_TYPE, `model-trace: probing ${label}`);

  // Retry once on transport-level failures; invalid-but-complete answers stay as evidence.
  const [bank, probes] = await Promise.all([
    pendingBank,
    Promise.all(
      challenges.map(async (challenge) => {
        const first = await runProbe(challenge);
        if (signal.aborted || !first.error || first.error === "empty response") return first;
        ctx.ui.notify(`ModelTrace: ${challenge.id} failed (${first.error}), retrying…`, "warning");
        return runProbe(challenge);
      }),
    ),
  ]);
  if (signal.aborted) return;

  let report: string;
  try {
    const outputs = probes.map(({ challenge, numbers }) => ({
      expected_count: challenge.expected_count,
      numbers,
    }));
    report = formatReport(analyzeGlobalOutputs(outputs, bank), probes, label);
  } catch (error) {
    const details = probes
      .map(
        (probe, i) =>
          `- ${probe.challenge.id}: ${probe.error ?? `${probe.numbers.length} numbers parsed`} (output #${i + 1})`,
      )
      .join("\n");
    report = `## ModelTrace 模型归因\n\n**待测模型**: \`${label}\`\n\n分析失败: ${errMsg(error)}\n\n${details}`;
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(0);
  pi.sendMessage({
    customType: MESSAGE_TYPE,
    content: report,
    display: true,
    details: { model: label, elapsedSeconds: Number(elapsed) },
  });
  ctx.ui.notify(`ModelTrace finished in ${elapsed}s`, "info");
}

export default function piModelTrace(pi: ExtensionAPI) {
  let activeRun: AbortController | undefined;
  pi.on("session_shutdown", () => activeRun?.abort());

  pi.registerCommand("model-trace", {
    description:
      "Attribute the model actually serving pi: run 3 independent no-session numeric probes and score them against the ModelTrace bank",
    handler: async (args, ctx) => {
      if (activeRun) {
        ctx.ui.notify("A /model-trace run is already in progress", "warning");
        return;
      }
      const target = resolveTarget(args, ctx);
      if ("error" in target) {
        ctx.ui.notify(target.error, "error");
        return;
      }
      const controller = new AbortController();
      activeRun = controller;
      const signal = ctx.signal
        ? AbortSignal.any([controller.signal, ctx.signal])
        : controller.signal;
      try {
        await executeTrace(pi, target.label, ctx, signal);
      } catch (error) {
        if (!signal.aborted) ctx.ui.notify(`ModelTrace failed: ${errMsg(error)}`, "error");
      } finally {
        activeRun = undefined;
        if (!signal.aborted) ctx.ui.setStatus(MESSAGE_TYPE, undefined);
      }
    },
  });
}
