import type { ConnectionFace, SuggestionReply } from "./contracts.ts";
import { RPC_ENDPOINT } from "../shared.ts";

/** Delay before re-asking while the Host reports an in-flight generation. */
const RETRY_MS = 1_500;
/** Delay before retrying after a transport failure. */
const ERROR_RETRY_MS = 3_000;
/** Consecutive transport failures before giving up. */
const MAX_TRANSPORT_FAILURES = 5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validate one untrusted wire reply.
 * @param value - `result.value` from the suggestion endpoint.
 * @returns the typed state; unknown shapes become `none`.
 */
export function parseSuggestionReply(value: unknown): SuggestionReply {
  if (!isRecord(value)) return { state: "none" };
  const state = value["state"];
  if (state === "ready" && Array.isArray(value["texts"])) {
    const texts = value["texts"].filter(
      (text): text is string => typeof text === "string" && text.trim() !== "",
    );
    return texts.length === 0
      ? { state: "none" }
      : { state: "ready", texts, more: value["more"] === true };
  }
  if (state === "pending") return { state: "pending" };
  if (state === "disabled") return { state: "disabled" };
  return { state: "none" };
}

/**
 * Ask the Host for the current session's suggestion.
 *
 * The standard Connection caller supplies authentication, correlation, and
 * abort handling; no bundle dependency on the connection package is needed.
 * @param connection - the client `connection` service.
 * @param sessionId - current session identity.
 * @param signal - aborts the wait when the composer changes or unmounts.
 * @param another - ask the Host to generate one more suggestion.
 * @returns the validated reply.
 * @throws on transport failure or a failed Remote result.
 */
async function requestSuggestion(
  connection: ConnectionFace,
  sessionId: string,
  signal: AbortSignal,
  options: {
    readonly another?: boolean;
    readonly anotherWait?: boolean;
    readonly watcherId?: string;
  },
): Promise<SuggestionReply> {
  const payload: Record<string, unknown> = { sessionId };
  if (options.another === true) payload["another"] = true;
  if (options.anotherWait === true) payload["anotherWait"] = true;
  if (options.watcherId !== undefined) payload["watcherId"] = options.watcherId;
  const result = await connection.rpc.call("/api", RPC_ENDPOINT, payload, signal);
  if (!result.ok) throw new Error(result.error?.message ?? "suggestion request failed");
  return parseSuggestionReply(result.value);
}

/**
 * Notify the Host that a mounted composer overlay left `sessionId`.
 * @param connection - the client `connection` service.
 * @param sessionId - session identity being left.
 * @param watcherId - stable lifetime identity registered by earlier queries.
 */
export function leaveSuggestion(
  connection: ConnectionFace,
  sessionId: string,
  watcherId: string,
): Promise<void> {
  return connection.rpc
    .call("/api", RPC_ENDPOINT, { sessionId, watcherId, leave: true })
    .then(() => undefined)
    .catch(() => undefined);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

/**
 * Ask until the Host has a final answer: again while it reports an in-flight
 * generation, and a few times after a transport failure.
 * @param connection - the client `connection` service.
 * @param sessionId - current session identity.
 * @param signal - ends the wait.
 * @param another - ask for one more suggestion; retries send `anotherWait` so
 *   one gesture never spends two model requests and never parks on a newer
 *   turn's initial generation.
 * @param watcherId - stable identity of the mounted composer lifetime.
 * @returns the final answer, or undefined when aborted or unreachable.
 */
export async function awaitSuggestion(
  connection: ConnectionFace,
  sessionId: string,
  signal: AbortSignal,
  another = false,
  watcherId?: string,
): Promise<Exclude<SuggestionReply, { state: "pending" }> | undefined> {
  let asking = another;
  for (let failures = 0; failures < MAX_TRANSPORT_FAILURES && !signal.aborted;) {
    try {
      const reply = await requestSuggestion(connection, sessionId, signal, {
        another: asking,
        anotherWait: another && !asking,
        ...(watcherId === undefined ? {} : { watcherId }),
      });
      if (signal.aborted) return undefined;
      if (reply.state !== "pending") return reply;
      failures = 0;
      await sleep(RETRY_MS, signal);
    } catch {
      failures += 1;
      if (failures < MAX_TRANSPORT_FAILURES) await sleep(ERROR_RETRY_MS, signal);
    }
    asking = false;
  }
  return undefined;
}
