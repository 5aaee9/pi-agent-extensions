// Custom gateways across OpenAI Completions, OpenAI Responses, Anthropic Messages,
// and Ollama Chat can reject Pi's default identity sentence and accept the request
// once that sentence is replaced. A Pi release that changes how any of those four
// adapters serializes its leading system prompt would silently break replacements.
import assert from "node:assert/strict";

import { isRecord } from "../../release/json.ts";
import type { JsonRecord } from "../../release/json.ts";
import type { RpcClient } from "./pi.ts";
import { scenario } from "./scenario.ts";
import {
  OLLAMA_DONE,
  anthropicReply,
  isOllamaChat,
  ndjson,
  ollamaHandler,
  ollamaText,
  responsesReply,
} from "./servers-custom-provider.ts";
import { bodyOf, chatReply, json } from "./servers.ts";
import type { LocalServer, RecordedRequest, Reply } from "./servers.ts";

const PACKAGE = "pi-custom-provider";
const ONLINE = { packages: [PACKAGE], offline: false };

const IDENTITY =
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.";
const NEUTRAL = "You are a helpful, knowledgeable, and direct AI assistant.";
const KEPT = "Be concise in your responses";

const MODELS = [
  { id: "gemini-2.5-pro", reasoning: true },
  { id: "claude-sonnet-4-5", reasoning: false },
  { id: "gpt-5.4", reasoning: false },
];

const RULES = [{ models: ["gemini-*", "claude-*"], from: IDENTITY, to: NEUTRAL }];

function recordAt(list: unknown, index: number, label: string): JsonRecord {
  assert.ok(Array.isArray(list), `${label} must be an array`);
  const item: unknown = list[index];
  assert.ok(isRecord(item), `${label}[${index}] must be an object`);
  return item;
}

function stringField(record: JsonRecord, key: string, label: string): string {
  const value: unknown = record[key];
  assert.ok(typeof value === "string", `${label}.${key} must be a string`);
  return value;
}

function assertPromptReplaced(prompt: string, provider: string, modelId: string): void {
  const label = `${provider}/${modelId}`;
  assert.ok(prompt.includes(NEUTRAL), `${label}: missing replacement text`);
  assert.equal(prompt.includes(IDENTITY), false, `${label}: original identity sentence stayed`);
  assert.ok(prompt.includes(KEPT), `${label}: surrounding system prompt was lost`);
  assert.deepEqual(
    prompt.match(/<model>.*?<\/model>/gsu),
    [`<model>\nYou are powered by the model ${modelId} (provider: ${provider}).\n</model>`],
    `${label}: replacement did not preserve the current model identity`,
  );
}

function assertPromptUnchanged(prompt: string, label: string): void {
  assert.ok(prompt.includes(IDENTITY), `${label}: original identity sentence missing`);
  assert.equal(prompt.includes(NEUTRAL), false, `${label}: unexpected replacement text`);
  assert.ok(prompt.includes(KEPT), `${label}: surrounding system prompt was lost`);
}

function userTextOf(body: JsonRecord, listKey: "messages" | "input"): string {
  const list = body[listKey];
  assert.ok(Array.isArray(list), `${listKey} must be an array`);
  const user: unknown = list.find((item: unknown) => isRecord(item) && item["role"] === "user");
  assert.ok(isRecord(user), `missing user message in ${listKey}`);
  const content: unknown = user["content"];
  if (typeof content === "string") return content;
  assert.ok(Array.isArray(content), `unexpected user content shape in ${listKey}`);
  return content
    .flatMap((part: unknown) =>
      isRecord(part) && typeof part["text"] === "string" ? [part["text"]] : [],
    )
    .join("\n");
}

function completionsPrompt(request: RecordedRequest): string {
  const body = bodyOf(request);
  assert.ok(Array.isArray(body["tools"]), "completions tools missing");
  const lead = recordAt(body["messages"], 0, "completions messages");
  assert.ok(lead["role"] === "system" || lead["role"] === "developer");
  const content: unknown = lead["content"];
  if (typeof content === "string") return content;
  const part = recordAt(content, 0, "completions messages[0].content");
  assert.equal(part["type"], "text");
  assert.ok(isRecord(part["cache_control"]), "completions cache_control lost");
  return stringField(part, "text", "completions part");
}

function responsesPrompt(request: RecordedRequest): string {
  const body = bodyOf(request);
  assert.ok(Array.isArray(body["tools"]), "responses tools missing");
  const lead = recordAt(body["input"], 0, "responses input");
  assert.ok(lead["role"] === "developer" || lead["role"] === "system");
  return stringField(lead, "content", "responses lead");
}

function anthropicPrompt(request: RecordedRequest): string {
  const body = bodyOf(request);
  assert.ok(Array.isArray(body["tools"]), "anthropic tools missing");
  const block = recordAt(body["system"], 0, "anthropic system");
  assert.equal(block["type"], "text");
  assert.ok(isRecord(block["cache_control"]), "anthropic cache_control lost");
  return stringField(block, "text", "anthropic block");
}

function ollamaPrompt(request: RecordedRequest): string {
  const body = bodyOf(request);
  assert.ok(Array.isArray(body["tools"]), "ollama tools missing");
  const lead = recordAt(body["messages"], 0, "ollama messages");
  assert.equal(lead["role"], "system");
  return stringField(lead, "content", "ollama lead");
}

function nativeRoute(request: RecordedRequest): Reply {
  const path = request.url.split("?")[0] ?? "";
  if (path.endsWith("/v1/models")) return json({ data: MODELS });
  if (path.endsWith("/v1/chat/completions")) return chatReply({ text: "ok" });
  if (path.endsWith("/v1/responses")) return responsesReply("ok");
  if (path.endsWith("/v1/messages")) return anthropicReply("ok");
  return json({ error: `no route for ${path}` }, 404);
}

function buildConfig(nativeBaseUrl: string, ollamaBaseUrl: string): JsonRecord {
  return {
    modelsDev: false,
    providers: {
      completions: {
        baseURL: `${nativeBaseUrl}/completions/v1`,
        apiKey: "key",
        api: "openai-completions",
        promptReplacements: RULES,
      },
      "completions-cached": {
        baseURL: `${nativeBaseUrl}/completions-cached/v1`,
        apiKey: "key",
        api: "openai-completions",
        compat: { cacheControlFormat: "anthropic" },
        promptReplacements: RULES,
      },
      responses: {
        baseURL: `${nativeBaseUrl}/responses/v1`,
        apiKey: "key",
        api: "openai-responses",
        promptReplacements: RULES,
      },
      anthropic: {
        baseURL: `${nativeBaseUrl}/anthropic`,
        apiKey: "key",
        api: "anthropic-messages",
        modelsURL: `${nativeBaseUrl}/anthropic/v1/models`,
        promptReplacements: RULES,
      },
      plain: {
        baseURL: `${nativeBaseUrl}/plain/v1`,
        apiKey: "key",
        api: "openai-completions",
      },
      ollama: {
        baseURL: ollamaBaseUrl,
        apiKey: "ollama",
        api: "ollama",
        promptReplacements: RULES,
      },
    },
  };
}

function lastNative(native: LocalServer, prefix: string): RecordedRequest {
  const match = native.requests.findLast(
    (request) => request.url.startsWith(`/${prefix}/`) && !request.url.endsWith("/models"),
  );
  assert.ok(match !== undefined, `missing request for ${prefix}`);
  return match;
}

function lastOllama(ollama: LocalServer, label: string): RecordedRequest {
  const match = ollama.requests.findLast(isOllamaChat);
  assert.ok(match !== undefined, `missing ollama request for ${label}`);
  return match;
}

async function runTurn(
  client: RpcClient,
  provider: string,
  modelId: string,
  prompt: string,
): Promise<void> {
  const selected = await client.send({ type: "set_model", provider, modelId });
  assert.equal(selected["success"], true, `${provider}/${modelId}: ${JSON.stringify(selected)}`);
  await client.prompt(prompt);
}

async function exerciseNativeApis(client: RpcClient, native: LocalServer): Promise<void> {
  await client.prompt(IDENTITY);
  const compGemini = lastNative(native, "completions");
  assertPromptReplaced(completionsPrompt(compGemini), "completions", "gemini-2.5-pro");
  assert.equal(userTextOf(bodyOf(compGemini), "messages"), IDENTITY);

  await runTurn(client, "completions", "gpt-5.4", "gpt");
  assertPromptUnchanged(
    completionsPrompt(lastNative(native, "completions")),
    "completions/gpt-5.4",
  );

  await runTurn(client, "plain", "gemini-2.5-pro", "plain");
  assertPromptUnchanged(completionsPrompt(lastNative(native, "plain")), "plain/gemini-2.5-pro");

  await runTurn(client, "completions-cached", "claude-sonnet-4-5", "cached");
  assertPromptReplaced(
    completionsPrompt(lastNative(native, "completions-cached")),
    "completions-cached",
    "claude-sonnet-4-5",
  );

  await runTurn(client, "responses", "gemini-2.5-pro", IDENTITY);
  const respGemini = lastNative(native, "responses");
  assertPromptReplaced(responsesPrompt(respGemini), "responses", "gemini-2.5-pro");
  assert.equal(userTextOf(bodyOf(respGemini), "input"), IDENTITY);

  await runTurn(client, "anthropic", "claude-sonnet-4-5", IDENTITY);
  const antClaude = lastNative(native, "anthropic");
  assertPromptReplaced(anthropicPrompt(antClaude), "anthropic", "claude-sonnet-4-5");
  assert.equal(userTextOf(bodyOf(antClaude), "messages"), IDENTITY);
}

async function exerciseOllama(client: RpcClient, ollama: LocalServer): Promise<void> {
  await runTurn(client, "ollama", "gemini-2.5-pro", IDENTITY);
  const ollamaGemini = lastOllama(ollama, "gemini-2.5-pro");
  assertPromptReplaced(ollamaPrompt(ollamaGemini), "ollama", "gemini-2.5-pro");
  assert.equal(userTextOf(bodyOf(ollamaGemini), "messages"), IDENTITY);

  await runTurn(client, "ollama", "gpt-5.4", "ollama-gpt");
  const ollamaGpt = lastOllama(ollama, "gpt-5.4");
  assertPromptUnchanged(ollamaPrompt(ollamaGpt), "ollama/gpt-5.4");
}

scenario(
  "promptReplacements rewrites only the leading system prompt for matching models across all four APIs",
  ONLINE,
  async ({ world, server, rpc }) => {
    world.mergeSettings({ retry: { enabled: false } });
    const native = await server(nativeRoute);
    const ollama = await server(
      ollamaHandler(["gemini-2.5-pro", "gpt-5.4"], () => ndjson([ollamaText("ok"), OLLAMA_DONE])),
    );
    world.writeAgentFile("custom-provider.json", buildConfig(native.baseUrl, ollama.baseUrl));

    const client = rpc([
      "--no-session",
      "--approve",
      "--tools",
      "read",
      "--thinking",
      "off",
      "--provider",
      "completions",
      "--model",
      "gemini-2.5-pro",
    ]);

    await exerciseNativeApis(client, native);
    await exerciseOllama(client, ollama);
    assert.deepEqual(client.extensionErrors(), []);
  },
);
