/** What the local model endpoint sends back, with the timing a test chooses. */
import { setTimeout as sleep } from "node:timers/promises";

import type { Exchange } from "./model-server.ts";

export { sleep };

/** How the endpoint answers one model request. */
export type Script = (exchange: Exchange) => Promise<void>;

/** Text that the estimator counts as exactly `tokens` tokens. */
export const words = (tokens: number): string => "word ".repeat(tokens);

/** Call `write` `count` times, once every `every` ms, without drifting. */
async function paced(count: number, every: number, write: () => void): Promise<void> {
  const startedAt = performance.now();
  for (let index = 0; index < count; index += 1) {
    write();
    await sleep(Math.max(0, startedAt + (index + 1) * every - performance.now()));
  }
}

/** Stream `count` chunks of `tokens` tokens, one every `every` ms. */
export async function stream(
  exchange: Exchange,
  field: "content" | "reasoning_content",
  count: number,
  tokens: number,
  every: number,
): Promise<void> {
  await paced(count, every, () => exchange.chunk({ [field]: words(tokens) }));
}

/** End a Chat Completions reply; without a token count the provider reports no usage. */
export function finish(exchange: Exchange, outputTokens?: number, reason = "stop"): void {
  exchange.chunk({}, reason);
  if (outputTokens !== undefined) {
    exchange.usage({
      prompt_tokens: 1000,
      completion_tokens: outputTokens,
      total_tokens: 1000 + outputTokens,
      prompt_tokens_details: { cached_tokens: 800 },
    });
  }
  exchange.done();
}

/** A plain text reply finished with `stop`. */
export function replyText(text: string): Script {
  return async (exchange) => {
    exchange.chunk({ role: "assistant", content: text });
    exchange.chunk({}, "stop");
    exchange.done();
  };
}

/** A whole reply: `count` chunks of `tokens` tokens after `ttft` ms, all of them reported. */
export function reply(ttft: number, count: number, tokens: number, every = 100): Script {
  return async (exchange) => {
    await sleep(ttft);
    await stream(exchange, "content", count, tokens, every);
    finish(exchange, count * tokens);
  };
}

/**
 * A Responses API reply that announces a reasoning item, optionally streams a summary
 * of it, and then answers. Chat Completions has no way to announce hidden reasoning.
 */
export function reasoned(options: {
  readonly startsAt: number;
  readonly summary?: { readonly after: number; readonly text: string };
  /** Time from the start of the reasoning item to its end. */
  readonly lasts: number;
  readonly chunks: number;
  readonly outputTokens: number;
}): Script {
  const { startsAt, summary, lasts, chunks, outputTokens } = options;
  return async (exchange) => {
    const reasoning = { type: "reasoning", id: "rs_1" };
    const message = { type: "message", id: "msg_1", role: "assistant" };
    await sleep(startsAt);
    exchange.event({
      type: "response.output_item.added",
      output_index: 0,
      item: { ...reasoning, summary: [] },
    });
    if (summary !== undefined) {
      await sleep(summary.after);
      exchange.event({
        type: "response.reasoning_summary_text.delta",
        output_index: 0,
        delta: summary.text,
      });
    }
    await sleep(lasts - (summary?.after ?? 0));
    exchange.event({
      type: "response.output_item.done",
      output_index: 0,
      item: {
        ...reasoning,
        summary: summary === undefined ? [] : [{ type: "summary_text", text: summary.text }],
      },
    });
    exchange.event({
      type: "response.output_item.added",
      output_index: 1,
      item: { ...message, content: [] },
    });
    await paced(chunks, 100, () =>
      exchange.event({ type: "response.output_text.delta", output_index: 1, delta: words(10) }),
    );
    exchange.event({
      type: "response.output_item.done",
      output_index: 1,
      item: { ...message, content: [{ type: "output_text", text: words(chunks * 10) }] },
    });
    exchange.event({
      type: "response.completed",
      response: {
        id: "resp_1",
        status: "completed",
        usage: { input_tokens: 100, output_tokens: outputTokens, total_tokens: 100 + outputTokens },
      },
    });
    exchange.done();
  };
}
