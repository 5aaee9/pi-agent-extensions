import type { JsonRecord, PromptReplacement } from "./types.ts";
import { asRecord, isSafeModelId } from "./util.ts";

// `*` is the only wildcard. Everything else, including characters that are
// special in a regular expression, matches itself so a model ID can be named
// exactly.
const REGEX_METACHARACTER = /[\\^$.*+?()[\]{}|]/u;

function modelMatchesPattern(modelId: string, pattern: string): boolean {
  let source = "^";
  for (const character of pattern) {
    if (character === "*") source += ".*";
    else source += REGEX_METACHARACTER.test(character) ? `\\${character}` : character;
  }
  return new RegExp(`${source}$`, "u").test(modelId);
}

export function parsePromptReplacements(provider: string, value: unknown): PromptReplacement[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`provider ${provider} promptReplacements must be an array`);
  }
  return value.map((rule, index) => parsePromptReplacement(provider, index, rule));
}

function parsePromptReplacement(
  provider: string,
  index: number,
  value: unknown,
): PromptReplacement {
  const label = `provider ${provider} promptReplacements[${index}]`;
  const rule = asRecord(value);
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
}

function ruleMatches(rule: PromptReplacement, modelId: string) {
  return rule.models.some((pattern) => modelMatchesPattern(modelId, pattern));
}

function applyTextReplacements(
  text: string,
  rules: readonly PromptReplacement[],
  modelId: string,
): string {
  let content = text;
  for (const rule of rules) {
    if (rule.from.length === 0 || !ruleMatches(rule, modelId)) continue;
    if (!content.includes(rule.from)) continue;
    content = content.split(rule.from).join(rule.to);
  }
  return content;
}

function rewriteTextBlocks(
  blocks: readonly unknown[],
  rules: readonly PromptReplacement[],
  modelId: string,
): unknown[] | undefined {
  let changed = false;
  const nextBlocks = blocks.map((item) => {
    const block = asRecord(item);
    if (!block || block.type !== "text" || typeof block.text !== "string") return item;
    const text = applyTextReplacements(block.text, rules, modelId);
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

  if (model.api === "openai-responses") {
    if (!Array.isArray(request.input)) return undefined;
    const lead = asRecord(request.input[0]);
    if (
      !lead ||
      (lead.type !== undefined && lead.type !== "message") ||
      (lead.role !== "developer" && lead.role !== "system") ||
      typeof lead.content !== "string"
    ) {
      return undefined;
    }
    const content = applyTextReplacements(lead.content, rules, model.id);
    return content === lead.content
      ? undefined
      : { ...request, input: [{ ...lead, content }, ...request.input.slice(1)] };
  }

  if (model.api === "openai-completions") {
    if (!Array.isArray(request.messages)) return undefined;
    const lead = asRecord(request.messages[0]);
    if (!lead || (lead.role !== "system" && lead.role !== "developer")) return undefined;
    if (typeof lead.content === "string") {
      const content = applyTextReplacements(lead.content, rules, model.id);
      return content === lead.content
        ? undefined
        : { ...request, messages: [{ ...lead, content }, ...request.messages.slice(1)] };
    }
    if (Array.isArray(lead.content)) {
      const content = rewriteTextBlocks(lead.content, rules, model.id);
      return content === undefined
        ? undefined
        : { ...request, messages: [{ ...lead, content }, ...request.messages.slice(1)] };
    }
    return undefined;
  }

  if (model.api === "anthropic-messages") {
    if (typeof request.system === "string") {
      const system = applyTextReplacements(request.system, rules, model.id);
      return system === request.system ? undefined : { ...request, system };
    }
    if (Array.isArray(request.system)) {
      const system = rewriteTextBlocks(request.system, rules, model.id);
      return system === undefined ? undefined : { ...request, system };
    }
    return undefined;
  }

  if (model.api === "ollama-chat") {
    if (!Array.isArray(request.messages)) return undefined;
    const lead = asRecord(request.messages[0]);
    if (!lead || lead.role !== "system" || typeof lead.content !== "string") return undefined;
    const content = applyTextReplacements(lead.content, rules, model.id);
    return content === lead.content
      ? undefined
      : { ...request, messages: [{ ...lead, content }, ...request.messages.slice(1)] };
  }

  return undefined;
}
