import type { ExtensionAPI, UsageRecord } from "@earendil-works/pi-coding-agent";

// Pi's text-mode stdout is reserved for the answer that the fingerprint scorer reads.
export const USAGE_FLAG = "model-trace-usage-marker";

export default function captureProbeUsage(pi: ExtensionAPI) {
  pi.registerFlag(USAGE_FLAG, {
    type: "string",
    description: "Marker for this probe's usage records",
  });
  pi.on("message_end", ({ message }) => {
    if (message.role !== "assistant") return;
    const marker = pi.getFlag(USAGE_FLAG);
    if (typeof marker !== "string" || !marker) return;
    const { provider, responseModel, model, usage } = message;
    if (
      !(
        usage.totalTokens ||
        usage.input ||
        usage.output ||
        usage.cacheRead ||
        usage.cacheWrite ||
        usage.cost.total
      )
    )
      return;
    const record: UsageRecord = {
      kind: "model-trace",
      provider,
      model: responseModel ?? model,
      usage,
    };
    process.stderr.write(`\n${marker}${JSON.stringify(record)}\n`);
  });
}

/** Forward completed records, leaving the child's diagnostic stderr for failed attempts. */
export function recordProbeUsage(pi: ExtensionAPI, stderr: string, marker: string): string {
  const lines = stderr.split("\n");
  const diagnostics: string[] = [];
  for (const [index, line] of lines.entries()) {
    // An output-limited or killed child can end with a partial record.
    if (!line.startsWith(marker) || index === lines.length - 1) {
      diagnostics.push(line);
      continue;
    }
    pi.appendUsage(JSON.parse(line.slice(marker.length)) as UsageRecord);
  }
  return diagnostics.join("\n");
}
