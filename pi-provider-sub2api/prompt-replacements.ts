import { relaysByProvider } from "./types.ts";
import type { PromptReplacement } from "./types.ts";
import { asRecord, isSafeModelId } from "./util.ts";

// `*` is the only wildcard. Everything else, including characters that are
// special in a regular expression, matches itself so a model ID can be named
// exactly.
const REGEX_METACHARACTERS = /[\\^$.+?()[\]{}|]/g;
const ruleMatchers = new WeakMap<PromptReplacement, RegExp>();

function compileRuleMatcher(models: readonly string[]) {
  const branches = models.map((pattern) =>
    pattern.replace(REGEX_METACHARACTERS, "\\$&").replaceAll("*", ".*"),
  );
  return new RegExp(`^(?:${branches.join("|")})$`, "u");
}

function ruleMatches(rule: PromptReplacement, modelId: string) {
  let matcher = ruleMatchers.get(rule);
  if (!matcher) {
    matcher = compileRuleMatcher(rule.models);
    ruleMatchers.set(rule, matcher);
  }
  return matcher.test(modelId);
}

export function parsePromptReplacements(provider: string, value: unknown): PromptReplacement[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`provider ${provider} promptReplacements must be an array`);
  }
  return value.map((raw, index) => {
    const label = `provider ${provider} promptReplacements[${index}]`;
    const rule = asRecord(raw);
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
    const parsed: PromptReplacement = { models, from: rule.from, to: rule.to };
    ruleMatchers.set(parsed, compileRuleMatcher(models));
    return parsed;
  });
}

// Returns undefined when the payload should stay the object the caller already
// holds. Only the leading system prompt belongs to the rule.
export function applyPromptReplacements(
  payload: unknown,
  model: { provider: string; id: string; api: string } | undefined,
): Record<string, unknown> | undefined {
  if (model?.api !== "openai-codex-responses") return undefined;
  const rules = relaysByProvider.get(model.provider)?.promptReplacements;
  if (!rules || rules.length === 0) return undefined;

  const request = asRecord(payload);
  if (!request || request.model !== model.id || !Array.isArray(request.input)) return undefined;

  const lead = asRecord(request.input[0]);
  if (
    !lead ||
    (lead.type !== undefined && lead.type !== "message") ||
    (lead.role !== "developer" && lead.role !== "system") ||
    typeof lead.content !== "string"
  ) {
    return undefined;
  }

  let content = lead.content;
  for (const rule of rules) {
    if (!rule.from || !ruleMatches(rule, model.id) || !content.includes(rule.from)) continue;
    content = content.replaceAll(rule.from, () => rule.to);
  }
  return content === lead.content
    ? undefined
    : { ...request, input: [{ ...lead, content }, ...request.input.slice(1)] };
}
