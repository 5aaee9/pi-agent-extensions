import { isResponsesApi } from "./types.ts";
import type { RelayServerTools, ServerToolDefinition, SupportedApi } from "./types.ts";
import { asRecord, isSafeModelId } from "./util.ts";

const SERVER_TOOL_GROUPS = new Set(["responses", "anthropic"]);
const UNSUPPORTED_RESPONSES_TYPES = new Set([
  "apply_patch",
  "computer",
  "computer_use",
  "computer_use_preview",
  "custom",
  "function",
  "image_generation",
  "local_shell",
  "namespace",
]);
const UNSUPPORTED_ANTHROPIC_PREFIXES = ["bash_", "computer_", "memory_", "text_editor_"];
const ANTHROPIC_TOOL_NAMES: readonly [string, string][] = [
  ["web_search_", "web_search"],
  ["web_fetch_", "web_fetch"],
  ["code_execution_", "code_execution"],
  ["tool_search_tool_regex", "tool_search_tool_regex"],
  ["tool_search_tool_bm25", "tool_search_tool_bm25"],
];

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateResponsesServerTool(label: string, tool: ServerToolDefinition, type: string) {
  if (UNSUPPORTED_RESPONSES_TYPES.has(type)) {
    throw new Error(
      `${label} type ${JSON.stringify(type)} requires client-side handling or returns output Pi cannot retain`,
    );
  }

  switch (type) {
    case "file_search":
      if (
        !Array.isArray(tool.vector_store_ids) ||
        tool.vector_store_ids.length === 0 ||
        !tool.vector_store_ids.every(isNonEmptyString)
      ) {
        throw new Error(`${label} file_search requires non-empty vector_store_ids`);
      }
      return;
    case "code_interpreter":
      if (!(isNonEmptyString(tool.container) || asRecord(tool.container)?.type === "auto")) {
        throw new Error(`${label} code_interpreter requires a container ID or { "type": "auto" }`);
      }
      return;
    case "shell": {
      const env = asRecord(tool.environment);
      if (!env || (env.type !== "container_auto" && env.type !== "container_reference")) {
        throw new Error(`${label} shell requires a hosted container environment`);
      }
      if (env.type === "container_reference" && !isNonEmptyString(env.container_id)) {
        throw new Error(`${label} shell container_reference requires container_id`);
      }
      return;
    }
    case "mcp":
      if (!isNonEmptyString(tool.server_label)) {
        throw new Error(`${label} mcp requires server_label`);
      }
      if (!(isNonEmptyString(tool.server_url) || isNonEmptyString(tool.connector_id))) {
        throw new Error(`${label} mcp requires server_url or connector_id`);
      }
      if (tool.require_approval !== "never") {
        throw new Error(`${label} mcp requires require_approval "never"; Pi cannot approve calls`);
      }
      return;
    case "tool_search":
      if (tool.execution !== "server") {
        throw new Error(`${label} tool_search requires execution "server"`);
      }
      return;
  }
}

function validateAnthropicServerTool(label: string, tool: ServerToolDefinition, type: string) {
  if (UNSUPPORTED_ANTHROPIC_PREFIXES.some((prefix) => type.startsWith(prefix))) {
    throw new Error(
      `${label} type ${JSON.stringify(type)} requires client-side handling and is not a server tool`,
    );
  }
  const expectedName = ANTHROPIC_TOOL_NAMES.find(([prefix]) => type.startsWith(prefix))?.[1];
  if (expectedName && tool.name !== expectedName) {
    throw new Error(`${label} type ${JSON.stringify(type)} requires name ${expectedName}`);
  }
}

function parseServerToolList(
  provider: string,
  group: "responses" | "anthropic",
  value: unknown,
): ServerToolDefinition[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`provider ${provider} serverTools.${group} must be an array`);
  }

  return value.map((candidate, index) => {
    const label = `provider ${provider} serverTools.${group}[${index}]`;
    const tool = asRecord(candidate);
    if (!tool) throw new Error(`${label} must be an object`);
    if (!isSafeModelId(tool.type, 128)) {
      throw new Error(`${label} must have a valid non-empty type`);
    }
    if (group === "responses") validateResponsesServerTool(label, tool, tool.type);
    else validateAnthropicServerTool(label, tool, tool.type);
    return structuredClone(tool);
  });
}

export function parseServerTools(provider: string, value: unknown): RelayServerTools | undefined {
  if (value === undefined) return undefined;
  const config = asRecord(value);
  if (!config) throw new Error(`provider ${provider} serverTools must be an object`);

  for (const group of Object.keys(config)) {
    if (!SERVER_TOOL_GROUPS.has(group)) {
      throw new Error(
        `provider ${provider} has unsupported serverTools group ${JSON.stringify(group)}; expected responses or anthropic`,
      );
    }
  }

  const serverTools = {
    responses: parseServerToolList(provider, "responses", config.responses),
    anthropic: parseServerToolList(provider, "anthropic", config.anthropic),
  };
  return serverTools.responses.length > 0 || serverTools.anthropic.length > 0
    ? serverTools
    : undefined;
}

export function validateServerToolsForApi(
  provider: string,
  api: SupportedApi | undefined,
  serverTools: RelayServerTools | undefined,
) {
  if (!api || !serverTools) return;
  if (isResponsesApi(api) && serverTools.anthropic.length > 0) {
    throw new Error(`provider ${provider} cannot use serverTools.anthropic with api ${api}`);
  }
  if (api === "anthropic-messages" && serverTools.responses.length > 0) {
    throw new Error(`provider ${provider} cannot use serverTools.responses with api ${api}`);
  }
  if (api === "openai-completions") {
    throw new Error(`provider ${provider} cannot use serverTools with api openai-completions`);
  }
}
