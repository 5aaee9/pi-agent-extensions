import { clampThinkingLevel, type Api, type Model } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { generateChallenges } from "./vendor/lmfpd-sdk/index.js";
import { getDetector } from "./detector.ts";
import { runProbe } from "./probe.ts";
import { formatReport, type TraceEntry } from "./report.ts";

const TYPE = "model-trace";

function resolveTarget(args: string, ctx: ExtensionCommandContext): Model<Api> | { error: string } {
  const query = args.trim();
  if (!query) {
    return ctx.model ?? { error: "No model selected. Usage: /model-trace [provider/model]" };
  }
  const slash = query.indexOf("/");
  const direct =
    slash !== -1
      ? ctx.modelRegistry.find(query.slice(0, slash), query.slice(slash + 1))
      : undefined;
  if (direct) return direct;
  const candidates = ctx.modelRegistry.getAvailable().filter((model) => model.id === query);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    return {
      error: `Ambiguous model "${query}": ${candidates.map((m) => `${m.provider}/${m.id}`).join(", ")}`,
    };
  }
  return { error: `Unknown model "${query}". Usage: /model-trace [provider/model]` };
}

export default function piModelTrace(pi: ExtensionAPI) {
  let active: AbortController | undefined;
  pi.on("session_shutdown", () => {
    active?.abort();
  });
  pi.registerEntryRenderer<TraceEntry>(TYPE, (entry) => new Text(entry.data?.report ?? "", 1, 1));
  pi.registerCommand(TYPE, {
    description: "Probe a Pi model and compare its numeric fingerprint locally with Dubias",
    handler: async (args, ctx) => {
      if (active) {
        ctx.ui.notify("A /model-trace run is already in progress", "warning");
        return;
      }
      const model = resolveTarget(args, ctx);
      if ("error" in model) {
        ctx.ui.notify(model.error, "error");
        return;
      }
      const label = model.provider + "/" + model.id;
      const thinking = clampThinkingLevel(model, ctx.thinkingLevel ?? pi.getThinkingLevel());
      const controller = new AbortController();
      active = controller;
      const signal = ctx.signal
        ? AbortSignal.any([controller.signal, ctx.signal])
        : controller.signal;
      try {
        await ctx.waitForIdle();
        if (signal.aborted) return;
        const detector = await getDetector().catch(() => undefined);
        if (signal.aborted) return;
        if (!detector) {
          ctx.ui.notify(
            "ModelTrace failed: 本地参考库缺失、损坏或版本不匹配，请重新安装插件。",
            "error",
          );
          return;
        }
        const started = Date.now();
        const challenges = generateChallenges(3);
        const totals = { tokens: 0, cost: 0 };
        const batch = { pi, ctx, model, thinking, signal, totals };
        const states = challenges.map((c) => "0/" + c.expected_count);
        const refresh = () =>
          ctx.ui.setStatus(
            TYPE,
            "model-trace: " + states.map((s, i) => "#" + (i + 1) + " " + s).join(" · "),
          );
        refresh();
        const probes = await Promise.all(
          challenges.map((c, i) =>
            runProbe(batch, c, i, (status) => {
              states[i] = status;
              refresh();
            }),
          ),
        );
        if (signal.aborted) return;
        const analysis = detector.analyze(
          probes.map(({ text, expected_count }) => ({ text, expected_count })),
        );
        const seconds = Math.round((Date.now() - started) / 100) / 10;
        pi.appendEntry(
          TYPE,
          formatReport(analysis, probes, totals, label, seconds, detector.builtAt),
        );
        ctx.ui.notify("ModelTrace finished in " + seconds + "s", "info");
      } catch {
        if (!signal.aborted)
          ctx.ui.notify("ModelTrace failed: 检测未完成，请检查本地参考库和模型配置。", "error");
      } finally {
        if (!controller.signal.aborted) ctx.ui.setStatus(TYPE, undefined);
        controller.abort();
        active = undefined;
      }
    },
  });
}
