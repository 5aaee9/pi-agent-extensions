/** The authenticated route behind the session menu's "Regenerate title". */
import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-api-session-controller";
import type {} from "@deepseek-ai/dsh-client-connection";
import { SessionId, type Session } from "@deepseek-ai/dsh-session";
import { REGENERATE_ENDPOINT } from "../shared.ts";

/** The route only accepts a small JSON envelope. */
const MAX_REQUEST_BYTES = 4096;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Read the session ID out of a standard Client envelope. */
function parseRequest(raw: string): { rpcId: string; sessionId: string } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || parsed["type"] !== "client-request") return undefined;
  const { rpcId, method, payload } = parsed;
  if (typeof rpcId !== "string" || method !== REGENERATE_ENDPOINT || !isRecord(payload)) {
    return undefined;
  }
  const { sessionId } = payload;
  if (typeof sessionId !== "string" || sessionId === "" || sessionId.length > 256) return undefined;
  return { rpcId, sessionId };
}

/**
 * Serve explicit title regeneration on the Connection API.
 *
 * A session the host has not loaded is resumed first, exactly as the host's own
 * rename does. `refresh` replaces even a manual title, because the user asked
 * for it; a failed generation leaves the current title in place.
 * @param ctx - Host-plane context carrying the title service.
 * @param requested - sessions whose title the user is regenerating right now,
 *   so the provider runs while automatic titles are off.
 */
export function registerRegenerateRoute(ctx: Context, requested: WeakSet<Session>): void {
  const regenerate = async (scope: Context, id: string, signal: AbortSignal): Promise<string> => {
    const found = await scope.sessionController.resolveAgent(SessionId(id));
    if ("error" in found) throw found.error;
    const { session } = found.agent;
    requested.add(session);
    try {
      const snapshot = await scope.sessionTitle.refresh(session, signal);
      if (snapshot === undefined) throw new Error("the session has no message to summarize");
      return snapshot.title;
    } finally {
      requested.delete(session);
    }
  };
  ctx.inject(["connection", "sessionController", "sessionTitle"], (scope) => {
    scope.effect(
      () =>
        scope.connection.fetch.register({
          path: `/api/${REGENERATE_ENDPOINT}`,
          methods: ["POST"],
          requestBody: "buffered",
          fetch: async (request) => {
            const raw = await request.text();
            if (Buffer.byteLength(raw, "utf8") > MAX_REQUEST_BYTES) {
              return new Response("request too large", { status: 413 });
            }
            const parsed = parseRequest(raw);
            if (parsed === undefined) return new Response("bad request", { status: 400 });
            const result = await regenerate(scope, parsed.sessionId, request.signal).then(
              (title) => ({ ok: true, value: { title } }),
              (error: unknown) => ({
                ok: false,
                error: {
                  code: "thread-summary/failed",
                  message: error instanceof Error ? error.message : String(error),
                  details: {},
                },
              }),
            );
            return Response.json(
              { type: "server-response", rpcId: parsed.rpcId, result },
              { headers: { "cache-control": "no-store" } },
            );
          },
        }),
      "dsh-thread-summary: regenerate route",
    );
  });
}
