import { describe, expect, it } from "vitest";

import { parseProvider, parseRootConfig } from "../config.ts";
import { applyPromptReplacements } from "../prompt-replacements.ts";
import type { PromptReplacement } from "../types.ts";

const IDENTITY =
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.";
const NEUTRAL = "You are a helpful, knowledgeable, and direct AI assistant.";
const SECRET = "sk-secret-api-key";

const RULES: PromptReplacement[] = [
  {
    models: ["gemini-*", "claude-*"],
    from: IDENTITY,
    to: NEUTRAL,
  },
];

function entry(extra: Record<string, unknown> = {}) {
  return {
    baseURL: "https://gateway.example.com/v1",
    apiKey: SECRET,
    api: "openai-completions",
    ...extra,
  };
}

function rulesMap(entries: Record<string, PromptReplacement[]>) {
  return new Map<string, readonly PromptReplacement[]>(Object.entries(entries));
}

describe("prompt replacement configuration", () => {
  it("loads documented rules, accepts prompt_replacements alias, and drops unknown rule fields", () => {
    const provider = parseProvider(
      "gateway",
      entry({
        api: "anthropic-messages",
        promptReplacements: [{ ...RULES[0], note: "antigravity" }],
      }),
      {},
    );
    expect(provider.promptReplacements).toEqual(RULES);

    const snakeCase = parseProvider(
      "gateway",
      entry({
        prompt_replacements: RULES,
      }),
      {},
    );
    expect(snakeCase.promptReplacements).toEqual(RULES);
  });

  it("parses the README example configuration cleanly", () => {
    const root = parseRootConfig({
      providers: {
        gateway: {
          baseURL: "https://gateway.example.com/v1",
          apiKey: "$GATEWAY_API_KEY",
          api: "anthropic-messages",
          promptReplacements: [
            {
              models: ["claude-*", "gemini-*"],
              from: IDENTITY,
              to: NEUTRAL,
            },
          ],
        },
      },
    });
    const provider = parseProvider("gateway", root.providers.gateway, root.cache);
    expect(provider.promptReplacements).toEqual([
      {
        models: ["claude-*", "gemini-*"],
        from: IDENTITY,
        to: NEUTRAL,
      },
    ]);
  });

  it.each([
    ["omitted", {}],
    ["an empty list", { promptReplacements: [] }],
  ])("stores no rules when the field is %s", (_label, extra) => {
    expect(parseProvider("gateway", entry(extra), {}).promptReplacements).toEqual([]);
  });

  it.each([
    [{ promptReplacements: null }, "provider gateway promptReplacements must be an array"],
    [{ promptReplacements: {} }, "provider gateway promptReplacements must be an array"],
    [{ promptReplacements: [null] }, "provider gateway promptReplacements[0] must be an object"],
    [
      { promptReplacements: [{}] },
      "provider gateway promptReplacements[0].models must be a non-empty array",
    ],
    [
      { promptReplacements: [{ models: [] }] },
      "provider gateway promptReplacements[0].models must be a non-empty array",
    ],
    [
      { promptReplacements: [{ models: [""] }] },
      "provider gateway promptReplacements[0].models[0] must be a model ID or wildcard pattern",
    ],
    [
      { promptReplacements: [{ models: [" gemini-*"] }] },
      "provider gateway promptReplacements[0].models[0] must be a model ID or wildcard pattern",
    ],
    [
      { promptReplacements: [{ models: ["gemini-\u0007*"] }] },
      "provider gateway promptReplacements[0].models[0] must be a model ID or wildcard pattern",
    ],
    [
      { promptReplacements: [{ models: ["g".repeat(257)] }] },
      "provider gateway promptReplacements[0].models[0] must be a model ID or wildcard pattern",
    ],
    [
      { promptReplacements: [{ models: ["gemini-*"], from: "" }] },
      "provider gateway promptReplacements[0].from must be a non-empty string",
    ],
    [
      { promptReplacements: [{ models: ["*"], from: "a" }] },
      "provider gateway promptReplacements[0].to must be a string",
    ],
    [
      { promptReplacements: [{ models: ["*"], from: "a", to: null }] },
      "provider gateway promptReplacements[0].to must be a string",
    ],
    [
      { prompt_replacements: "bad", token: SECRET },
      "provider gateway promptReplacements must be an array",
    ],
  ])("rejects %j without leaking apiKey or token", (extra, message) => {
    const parse = () => parseProvider("gateway", entry(extra), {});
    expect(parse).toThrow(message);
    expect(parse).not.toThrow(SECRET);
  });
});

describe("prompt replacement application", () => {
  const tools = [{ type: "function", name: "read" }];
  const rules = rulesMap({ gateway: RULES });

  describe("openai-completions", () => {
    const tail = [
      { role: "user", content: IDENTITY },
      { role: "system", content: IDENTITY },
      { role: "developer", content: IDENTITY },
    ];
    const completions = { provider: "gateway", api: "openai-completions" };

    function request(modelId: string, content: unknown, role = "system") {
      return {
        model: modelId,
        messages: [{ role, content }, ...tail],
        tools,
        temperature: 0,
      };
    }

    it.each(["system", "developer"])(
      "rewrites a leading %s string prompt and preserves later messages and payload fields",
      (role) => {
        const prompt = `before\n${IDENTITY}\nafter\n\n<rules>\n- Be concise\n</rules>`;
        const payload = request("gemini-2.5-pro", prompt, role);
        const result = applyPromptReplacements(
          payload,
          { ...completions, id: "gemini-2.5-pro" },
          rules,
        );
        expect(result).toEqual(request("gemini-2.5-pro", prompt.replace(IDENTITY, NEUTRAL), role));
        expect(result?.tools).toBe(tools);
        const messages = result?.messages;
        expect(messages).not.toBe(payload.messages);
        if (!Array.isArray(messages)) throw new Error("missing rewritten messages");
        expect(messages[1]).toBe(tail[0]);
        expect(messages[2]).toBe(tail[1]);
        expect(messages[3]).toBe(tail[2]);
        expect(payload.messages[0]?.content).toBe(prompt);
      },
    );

    it("rewrites text blocks inside an Anthropic cache_control array and preserves cache_control and non-text blocks", () => {
      const cacheControl = { type: "ephemeral", ttl: "1h" };
      const imageBlock = { type: "image_url", image_url: { url: "data:image/png;base64,abc" } };
      const payload = request("claude-sonnet-4-5", [
        { type: "text", text: `${IDENTITY}\nkeep`, cache_control: cacheControl },
        imageBlock,
      ]);
      const result = applyPromptReplacements(
        payload,
        { ...completions, id: "claude-sonnet-4-5" },
        rules,
      );
      expect(result).toEqual(
        request("claude-sonnet-4-5", [
          { type: "text", text: `${NEUTRAL}\nkeep`, cache_control: cacheControl },
          imageBlock,
        ]),
      );
      const messages = result?.messages;
      if (!Array.isArray(messages)) throw new Error("missing rewritten messages");
      const lead = messages[0] as { content: unknown[] } | undefined;
      expect(lead?.content[1]).toBe(imageBlock);
    });

    it.each([
      { messages: [] },
      { messages: [tail[0]] },
      { messages: [{ role: "system", content: 42 }] },
      { messages: [{ role: "system", content: [{ type: "image_url" }] }] },
    ])("leaves unexpected shapes unchanged: %j", (fields) => {
      expect(
        applyPromptReplacements(
          { model: "gemini-2.5-pro", ...fields },
          { ...completions, id: "gemini-2.5-pro" },
          rules,
        ),
      ).toBeUndefined();
    });
  });

  describe("openai-responses", () => {
    const tail = [
      { role: "user", content: IDENTITY },
      { role: "developer", content: IDENTITY },
    ];
    const responses = { provider: "gateway", api: "openai-responses" };

    function request(modelId: string, content: string, role = "developer") {
      return {
        model: modelId,
        input: [{ type: "message", role, content }, ...tail],
        tools,
        temperature: 0,
      };
    }

    it.each(["developer", "system"])("rewrites a leading %s input item only", (role) => {
      const payload = request("gemini-2.5-pro", `${IDENTITY}\nkeep`, role);
      const result = applyPromptReplacements(
        payload,
        { ...responses, id: "gemini-2.5-pro" },
        rules,
      );
      expect(result).toEqual(request("gemini-2.5-pro", `${NEUTRAL}\nkeep`, role));
      const input = result?.input;
      if (!Array.isArray(input)) throw new Error("missing rewritten input");
      expect(input[1]).toBe(tail[0]);
      expect(input[2]).toBe(tail[1]);
      expect(payload.input[0]?.content).toContain(IDENTITY);
    });

    it.each([
      { instructions: IDENTITY },
      { input: [] },
      { input: [tail[0]] },
      { input: [{ role: "developer", content: [IDENTITY] }] },
      { input: [{ type: "other", role: "system", content: IDENTITY }] },
    ])("leaves unexpected shapes unchanged: %j", (fields) => {
      expect(
        applyPromptReplacements(
          { model: "gemini-2.5-pro", ...fields },
          { ...responses, id: "gemini-2.5-pro" },
          rules,
        ),
      ).toBeUndefined();
    });
  });

  describe("anthropic-messages", () => {
    const messages = [
      { role: "user", content: IDENTITY },
      { role: "system", content: [{ type: "text", text: IDENTITY }] },
    ];
    const anthropic = { provider: "gateway", api: "anthropic-messages" };

    it("rewrites text blocks in system array, preserves cache_control and non-text blocks, and leaves messages untouched", () => {
      const cacheControl = { type: "ephemeral" };
      const oauthBlock = {
        type: "text",
        text: "You are Claude Code.",
        cache_control: cacheControl,
      };
      const promptBlock = { type: "text", text: `${IDENTITY}\nkeep`, cache_control: cacheControl };
      const customBlock = { type: "other", value: IDENTITY };
      const payload = {
        model: "claude-sonnet-4-5",
        system: [oauthBlock, promptBlock, customBlock],
        messages,
        tools,
      };
      const result = applyPromptReplacements(
        payload,
        { ...anthropic, id: "claude-sonnet-4-5" },
        rules,
      );
      expect(result).toEqual({
        model: "claude-sonnet-4-5",
        system: [
          oauthBlock,
          { type: "text", text: `${NEUTRAL}\nkeep`, cache_control: cacheControl },
          customBlock,
        ],
        messages,
        tools,
      });
      expect(result?.messages).toBe(messages);
      expect(result?.tools).toBe(tools);
      const rewrittenSystem = result?.system as unknown[];
      expect(rewrittenSystem[0]).toBe(oauthBlock);
      expect(rewrittenSystem[2]).toBe(customBlock);
      expect(promptBlock.text).toContain(IDENTITY);
    });

    it("rewrites a plain string system field", () => {
      const payload = {
        model: "claude-sonnet-4-5",
        system: `${IDENTITY}\nkeep`,
        messages,
      };
      expect(
        applyPromptReplacements(payload, { ...anthropic, id: "claude-sonnet-4-5" }, rules),
      ).toEqual({
        model: "claude-sonnet-4-5",
        system: `${NEUTRAL}\nkeep`,
        messages,
      });
    });

    it.each([{}, { system: [] }, { system: [{ type: "other", text: IDENTITY }] }, { system: 123 }])(
      "leaves absent or unexpected system shapes unchanged: %j",
      (fields) => {
        expect(
          applyPromptReplacements(
            { model: "claude-sonnet-4-5", messages, ...fields },
            { ...anthropic, id: "claude-sonnet-4-5" },
            rules,
          ),
        ).toBeUndefined();
      },
    );
  });

  describe("ollama-chat", () => {
    const tail = [
      { role: "user", content: IDENTITY },
      { role: "system", content: IDENTITY },
    ];
    const ollama = { provider: "gateway", api: "ollama-chat" };

    function request(modelId: string, content: string, role = "system") {
      return {
        model: modelId,
        messages: [{ role, content }, ...tail],
        stream: true,
        tools,
      };
    }

    it("rewrites leading system message content and preserves tail and tools", () => {
      const payload = request("gemini-2.5-pro", `${IDENTITY}\nkeep`);
      const result = applyPromptReplacements(payload, { ...ollama, id: "gemini-2.5-pro" }, rules);
      expect(result).toEqual(request("gemini-2.5-pro", `${NEUTRAL}\nkeep`));
      expect(result?.tools).toBe(tools);
      const messages = result?.messages;
      if (!Array.isArray(messages)) throw new Error("missing rewritten messages");
      expect(messages[1]).toBe(tail[0]);
      expect(messages[2]).toBe(tail[1]);
      expect(payload.messages[0]?.content).toContain(IDENTITY);
    });

    it.each([
      { messages: [] },
      { messages: [tail[0]] },
      { messages: [{ role: "developer", content: IDENTITY }] },
      { messages: [{ role: "system", content: [IDENTITY] }] },
    ])("leaves unexpected shapes unchanged: %j", (fields) => {
      expect(
        applyPromptReplacements(
          { model: "gemini-2.5-pro", ...fields },
          { ...ollama, id: "gemini-2.5-pro" },
          rules,
        ),
      ).toBeUndefined();
    });
  });

  describe("matching, ordering, and scoping", () => {
    const completions = { provider: "gateway", api: "openai-completions" };
    const req = (model: string, content: string) => ({
      model,
      messages: [{ role: "system", content }],
    });

    it.each([
      ["gemini-2.5-pro", NEUTRAL],
      ["gemini-", NEUTRAL],
      ["claude-sonnet-4-5", NEUTRAL],
      ["gemini", IDENTITY],
      ["my-gemini-2.5-pro", IDENTITY],
      ["Gemini-2.5-pro", IDENTITY],
      ["gpt-5.4", IDENTITY],
    ])("wildcard match for %s yields %s", (modelId, expected) => {
      const payload = req(modelId, IDENTITY);
      const result = applyPromptReplacements(payload, { ...completions, id: modelId }, rules);
      expect(result ?? payload).toEqual(req(modelId, expected));
      expect(result === undefined).toBe(expected === IDENTITY);
    });

    it("treats patterns as whole model IDs and keeps regex metacharacters literal", () => {
      const special = rulesMap({
        gateway: [
          { models: ["gpt-5.4"], from: "AA", to: "BB" },
          { models: ["a+b*"], from: "AA", to: "CC" },
        ],
      });
      expect(
        applyPromptReplacements(req("gpt-5.4", "AA"), { ...completions, id: "gpt-5.4" }, special),
      ).toEqual(req("gpt-5.4", "BB"));
      expect(
        applyPromptReplacements(
          req("gpt-5.4-mini", "AA"),
          { ...completions, id: "gpt-5.4-mini" },
          special,
        ),
      ).toBeUndefined();
      expect(
        applyPromptReplacements(req("gpt-5X4", "AA"), { ...completions, id: "gpt-5X4" }, special),
      ).toBeUndefined();
      expect(
        applyPromptReplacements(
          req("a+b-extra", "AA"),
          { ...completions, id: "a+b-extra" },
          special,
        ),
      ).toEqual(req("a+b-extra", "CC"));
      expect(
        applyPromptReplacements(req("aaab", "AA"), { ...completions, id: "aaab" }, special),
      ).toBeUndefined();
    });

    it("applies matching rules in declaration order, replaces every occurrence, and does not re-feed a rule into itself", () => {
      const chained = rulesMap({
        gateway: [
          { models: ["gemini-*"], from: "AA", to: "BB" },
          { models: ["*"], from: "BB", to: "CC" },
          { models: ["gpt-*"], from: "CC", to: "DD" },
        ],
      });
      expect(
        applyPromptReplacements(
          req("gemini-2.5-pro", "AA AA"),
          { ...completions, id: "gemini-2.5-pro" },
          chained,
        ),
      ).toEqual(req("gemini-2.5-pro", "CC CC"));

      const selfExpanding = rulesMap({
        gateway: [{ models: ["*"], from: "A", to: "AA" }],
      });
      expect(
        applyPromptReplacements(
          req("gemini-2.5-pro", "A"),
          { ...completions, id: "gemini-2.5-pro" },
          selfExpanding,
        ),
      ).toEqual(req("gemini-2.5-pro", "AA"));
    });

    it("skips a missing phrase without raising and runs later rules, and deletes text when to is empty", () => {
      const mixed = rulesMap({
        gateway: [
          { models: ["*"], from: "MISSING", to: "NO" },
          { models: ["gemini-*"], from: "AA", to: "" },
        ],
      });
      expect(
        applyPromptReplacements(
          req("gemini-2.5-pro", "AA and AA"),
          { ...completions, id: "gemini-2.5-pro" },
          mixed,
        ),
      ).toEqual(req("gemini-2.5-pro", " and "));
      expect(
        applyPromptReplacements(
          req("gemini-2.5-pro", "nothing matches"),
          { ...completions, id: "gemini-2.5-pro" },
          mixed,
        ),
      ).toBeUndefined();
    });

    it("scopes rules strictly to provider, current model, payload.model, and supported API", () => {
      const map = rulesMap({ gateway: [{ models: ["*"], from: "AA", to: "BB" }] });
      expect(applyPromptReplacements(req("gemini-2.5-pro", "AA"), undefined, map)).toBeUndefined();
      expect(
        applyPromptReplacements(
          req("gemini-2.5-pro", "AA"),
          { ...completions, provider: "other", id: "gemini-2.5-pro" },
          map,
        ),
      ).toBeUndefined();
      expect(
        applyPromptReplacements(
          req("other-model", "AA"),
          { ...completions, id: "gemini-2.5-pro" },
          map,
        ),
      ).toBeUndefined();
      expect(
        applyPromptReplacements(
          req("gemini-2.5-pro", "AA"),
          { provider: "gateway", id: "gemini-2.5-pro", api: "openai-codex-responses" },
          map,
        ),
      ).toBeUndefined();
    });
  });
});
