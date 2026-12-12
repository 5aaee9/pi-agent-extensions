import type { JsonRecord, PromptReplacement } from "./types.ts";
import { asRecord, isSafeModelId } from "./util.ts";

interface LeadApiShape {
  listKey: "input" | "messages";
  allowDeveloper: boolean;
  requireMessageType: boolean;
  allowBlocks: boolean;
}

const LEAD_API_SHAPES: ReadonlyMap<string, LeadApiShape> = new Map([
  [
    "openai-responses",
    { listKey: "input", allowDeveloper: true, requireMessageType: true, allowBlocks: false },
  ],
  [
    "openai-completions",
    { listKey: "messages", allowDeveloper: true, requireMessageType: false, allowBlocks: true },
  ],
  [
    "ollama-chat",
    { listKey: "messages", allowDeveloper: false, requireMessageType: false, allowBlocks: false },
  ],
]);

// `*` is the only wildcard; every other character matches itself literally.
// Greedy left-to-right scanning is equivalent to `^...$` wildcard matching and runs in O(n).
function modelMatchesPattern(modelId: string, pattern: string): boolean {
  const firstStar = pattern.indexOf("*");
  if (firstStar === -1) return modelId === pattern;
  const lastStar = pattern.lastIndexOf("*");
  const suffixLen = pattern.length - lastStar - 1;
  if (
    modelId.length < firstStar + suffixLen ||
    !modelId.startsWith(pattern.slice(0, firstStar)) ||
    (suffixLen > 0 && !modelId.endsWith(pattern.slice(lastStar + 1)))
  ) {
    return false;
  }
  if (firstStar === lastStar) return true;
  let pos = firstStar;
  const end = modelId.length - suffixLen;
  for (let star = firstStar; star < lastStar;) {
    const nextStar = pattern.indexOf("*", star + 1);
    if (nextStar > star + 1) {
      const segment = pattern.slice(star + 1, nextStar);
      const found = modelId.indexOf(segment, pos);
      if (found === -1 || found + segment.length > end) return false;
      pos = found + segment.length;
    }
    star = nextStar;
  }
  return true;
}

export function parsePromptReplacements(provider: string, value: unknown): PromptReplacement[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`provider ${provider} promptReplacements must be an array`);
  }
  return value.map((entry, index) => {
    const label = `provider ${provider} promptReplacements[${index}]`;
    const rule = asRecord(entry);
    if (!rule) throw new Error(`${label} must be an object`);
    if (!Array.isArray(rule.models) || rule.models.length === 0) {
      throw new Error(`${label}.models must be a non-empty array`);
    }
    const models = rule.models.map((pattern, patternIndex) => {
      if (!isSafeModelId(pattern)) {
        throw new Error(`${label}.models[${patternIndex}] must be a model ID or wildcard pattern`);
      }
      return pattern;
    });
    if (typeof rule.from !== "string" || rule.from.length === 0) {
      throw new Error(`${label}.from must be a non-empty string`);
    }
    if (typeof rule.to !== "string") {
      throw new Error(`${label}.to must be a string`);
    }
    return { models, from: rule.from, to: rule.to };
  });
}

function applyTextReplacements(text: string, rules: readonly PromptReplacement[]): string {
  let content = text;
  for (const rule of rules) {
    if (content.includes(rule.from)) content = content.split(rule.from).join(rule.to);
  }
  return content;
}

function rewritePromptValue(
  value: unknown,
  rules: readonly PromptReplacement[],
  allowBlocks: boolean,
): unknown {
  if (typeof value === "string") {
    const next = applyTextReplacements(value, rules);
    return next === value ? undefined : next;
  }
  if (!allowBlocks || !Array.isArray(value)) return undefined;
  let changed = false;
  const nextBlocks = value.map((item) => {
    const block = asRecord(item);
    if (!block || block.type !== "text" || typeof block.text !== "string") return item;
    const text = applyTextReplacements(block.text, rules);
    if (text === block.text) return item;
    changed = true;
    return { ...block, text };
  });
  return changed ? nextBlocks : undefined;
}

// Returns undefined when the payload should stay the object the caller already
// holds. Only the leading system prompt of the current API is rewritten.
export function applyPromptReplacements(
  payload: unknown,
  model: { provider: string; id: string; api: string } | undefined,
  rulesByProvider: ReadonlyMap<string, readonly PromptReplacement[]>,
): JsonRecord | undefined {
  if (!model) return undefined;
  const rules = rulesByProvider.get(model.provider);
  if (!rules || rules.length === 0) return undefined;

  const request = asRecord(payload);
  if (!request || request.model !== model.id) return undefined;

  const matched = rules.filter(
    (rule) =>
      rule.from.length > 0 && rule.models.some((pattern) => modelMatchesPattern(model.id, pattern)),
  );
  if (matched.length === 0) return undefined;

  if (model.api === "anthropic-messages") {
    const system = rewritePromptValue(request.system, matched, true);
    return system === undefined ? undefined : { ...request, system };
  }

  const shape = LEAD_API_SHAPES.get(model.api);
  if (!shape) return undefined;
  const list = request[shape.listKey];
  if (!Array.isArray(list)) return undefined;
  const lead = asRecord(list[0]);
  if (
    !lead ||
    (shape.requireMessageType && lead.type !== undefined && lead.type !== "message") ||
    (lead.role !== "system" && (!shape.allowDeveloper || lead.role !== "developer"))
  ) {
    return undefined;
  }
  const content = rewritePromptValue(lead.content, matched, shape.allowBlocks);
  return content === undefined
    ? undefined
    : { ...request, [shape.listKey]: [{ ...lead, content }, ...list.slice(1)] };
}
