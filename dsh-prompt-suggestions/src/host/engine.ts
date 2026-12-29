import type { Context } from "@deepseek-ai/cordis";
import { SessionId } from "@deepseek-ai/dsh-session";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";

import { ENDPOINT_WAIT_MS, MAX_HISTORY_TURNS, MAX_REQUESTS_PER_TURN } from "./constants.ts";
import { generateSuggestion, resolveSuggestionRoute } from "./generate.ts";
import { buildSuggestionPrompt, messageText, selectRecentTurns } from "./history.ts";

/** A `.volatile()` Config field, read live so Settings writes apply without restart. */
interface VolatileField<T> {
  get(): T | undefined;
}

/** The Host half's settings-editable configuration. */
export interface SuggestionConfig {
  enabled?: boolean | VolatileField<boolean>;
  /** `provider/model` that writes suggestions; empty follows the conversation. */
  model?: string | VolatileField<string>;
}

/** One answer to a browser suggestion query. */
export type SuggestionReply =
  /** Every suggestion for the current reply, oldest first, and whether another may be asked for. */
  | { readonly state: "ready"; readonly texts: readonly string[]; readonly more: boolean }
  | { readonly state: "pending" }
  | { readonly state: "none" }
  | { readonly state: "disabled" };

/** Options carried by one browser suggestion query. */
export interface SuggestionRequestOptions {
  /** Generate one more suggestion after an existing one for the completed turn. */
  readonly another?: boolean;
  /** Poll an in-flight extra suggestion without starting a second model request. */
  readonly anotherWait?: boolean;
  /** Stable identity of one mounted composer overlay lifetime. */
  readonly watcherId?: string;
  /** Announce that `watcherId` left this session. */
  readonly leave?: boolean;
}

interface SessionSuggestionState {
  watched: boolean;
  /** Open composer overlay lifetimes active in the current turn. */
  readonly watchers: Set<string>;
  /** Watchers carried over from the idle period before `turn/start` (cleared on next turn). */
  readonly priorWatchers: Set<string>;
  completedTurn: number | undefined;
  /** Suggestions for the completed turn, oldest first. */
  texts: readonly string[];
  /** Model requests spent on the completed turn. */
  requests: number;
  /** The generation in flight, if any. */
  controller: AbortController | undefined;
  readonly waiters: Set<() => void>;
}

function live<T>(value: T | VolatileField<T> | undefined, fallback: T): T {
  if (value === undefined) return fallback;
  if (typeof value === "object" && value !== null && "get" in value) return value.get() ?? fallback;
  return value;
}

function newState(): SessionSuggestionState {
  return {
    watched: false,
    watchers: new Set(),
    priorWatchers: new Set(),
    completedTurn: undefined,
    texts: [],
    requests: 0,
    controller: undefined,
    waiters: new Set(),
  };
}

function replyOf(state: SessionSuggestionState): SuggestionReply {
  if (state.controller !== undefined) return { state: "pending" };
  if (state.texts.length === 0) return { state: "none" };
  return {
    state: "ready",
    texts: state.texts,
    more: state.completedTurn !== undefined && state.requests < MAX_REQUESTS_PER_TURN,
  };
}

/** Whether a completed turn contains a human prompt and visible assistant text. */
function turnHasPredictionInput(session: Session, turn: number): boolean {
  const events = session.snapshotEvents();
  let hasUser = false;
  let hasAssistant = false;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) continue;
    if (event.type === "turn/start" && event.data.turn === turn) break;
    if (
      event.type === "user/message" &&
      event.data.source.kind === "user" &&
      messageText(event.data) !== ""
    ) {
      hasUser = true;
    }
    if (event.type === "assistant/message" && messageText(event.data.message) !== "") {
      hasAssistant = true;
    }
  }
  return hasUser && hasAssistant;
}

/**
 * Generate one ephemeral next-message suggestion per eligible completed turn,
 * and a bounded number of others when the user asks to replace it.
 *
 * The engine is deliberately not a session writer: generation reads derived
 * history and streams one auxiliary model response, and the result lives only
 * in this Host process' memory until the browser reads it or a new turn
 * invalidates it. The browser's first query marks a session as watched, so
 * compositions without a composer do not spend model calls.
 */
export class SuggestionEngine {
  private readonly states = new Map<string, SessionSuggestionState>();

  /**
   * @param ctx - Host context providing sessions, the LLM service, and logging.
   * @param config - live settings configuration.
   */
  constructor(
    private readonly ctx: Context,
    private readonly config: SuggestionConfig,
  ) {}

  /** Observe turn boundaries and keep per-session state fresh. */
  observe(session: Session, event: SessionEvent): void {
    if (event.type === "turn/start") {
      const state = this.states.get(session.id);
      if (state !== undefined) this.reset(state, undefined);
      return;
    }
    if (event.type !== "turn/end") return;
    const state = this.states.get(session.id);
    if (state === undefined) return;
    const completed = event.data.reason.kind === "completed";
    this.reset(state, completed ? event.data.turn : undefined);
    if (state.watched) this.startGeneration(session, state);
  }

  /** Drop every trace of a session that left the store. */
  forget(session: Session): void {
    const state = this.states.get(session.id);
    if (state === undefined) return;
    this.cancel(state);
    this.notify(state);
    this.states.delete(session.id);
  }

  /** Abort every in-flight generation and release waiters. */
  dispose(): void {
    for (const state of this.states.values()) {
      this.cancel(state);
      this.notify(state);
    }
    this.states.clear();
  }

  /**
   * Answer one browser query, waiting briefly for an in-flight generation.
   *
   * The first query for a live session marks it watched. Generation itself
   * starts only from a live `turn/end`, so replayed history never spends a
   * request. A query that arrives while the model is still working waits up to
   * the endpoint budget and then returns `pending`; the browser retries until a
   * terminal answer.
   * @param rawSessionId - untrusted wire session identity.
   * @param signal - request cancellation from the browser.
   * @param anotherOrOptions - request options (or legacy boolean `another` flag).
   * @returns the current suggestion state.
   */
  async request(
    rawSessionId: string,
    signal: AbortSignal,
    anotherOrOptions: boolean | SuggestionRequestOptions = false,
  ): Promise<SuggestionReply> {
    const options: SuggestionRequestOptions =
      typeof anotherOrOptions === "boolean" ? { another: anotherOrOptions } : anotherOrOptions;
    const another = options.another === true;
    const anotherWait = options.anotherWait === true;
    const isAnother = another || anotherWait;
    const watcherId = options.watcherId;

    if (options.leave === true) {
      const session = this.ctx.sessions.get(SessionId(rawSessionId));
      const existing = session === undefined ? undefined : this.states.get(session.id);
      if (existing !== undefined && watcherId !== undefined) {
        const removedCurrent = existing.watchers.delete(watcherId);
        const removedPrior = existing.priorWatchers.delete(watcherId);
        if (
          (removedCurrent || removedPrior) &&
          existing.watchers.size === 0 &&
          existing.waiters.size === 0
        ) {
          if (existing.priorWatchers.size === 0) existing.watched = false;
          if (existing.controller !== undefined) {
            this.cancel(existing);
            if (existing.texts.length === 0) existing.completedTurn = undefined;
          }
        }
      }
      return { state: "none" };
    }

    if (!this.enabled()) return { state: "disabled" };
    const session = this.ctx.sessions.get(SessionId(rawSessionId));
    if (session === undefined) return { state: "none" };

    let state = this.states.get(session.id);
    if (state === undefined) {
      state = newState();
      this.states.set(session.id, state);
    }
    state.watched = true;
    if (watcherId !== undefined && !isAnother && !signal.aborted) {
      state.watchers.add(watcherId);
      state.priorWatchers.delete(watcherId);
    }

    if (isAnother) {
      // Replacing a suggestion applies only after the completed turn already has one.
      // A delayed Down Arrow request from an earlier turn must never park on or cancel
      // the next turn's initial generation.
      if (state.texts.length === 0) return { state: "none" };
      if (another) this.startGeneration(session, state);
    }

    if (state.controller !== undefined) {
      await this.waitForChange(state, signal, ENDPOINT_WAIT_MS);
      // The browser aborts this query when the composer disappears, the
      // session switches, the switch turns off, or the user dismisses an extra
      // suggestion. Keep the in-flight model call while another open page or
      // waiter still expects its result, and never let an `another` abort
      // cancel a fresh turn's initial generation.
      if (signal.aborted) {
        if (watcherId !== undefined && !isAnother) {
          state.watchers.delete(watcherId);
          state.priorWatchers.delete(watcherId);
          if (
            state.watchers.size === 0 &&
            state.priorWatchers.size === 0 &&
            state.waiters.size === 0
          ) {
            state.watched = false;
          }
        }
        const canCancel = isAnother
          ? state.texts.length > 0 && state.waiters.size === 0
          : state.watchers.size === 0 && state.waiters.size === 0;
        if (state.controller !== undefined && canCancel) {
          this.cancel(state);
          if (state.texts.length === 0) state.completedTurn = undefined;
        }
      }
    }

    if (!this.enabled()) return { state: "disabled" };
    return replyOf(state);
  }

  private enabled(): boolean {
    return live(this.config.enabled, true);
  }

  private startGeneration(session: Session, state: SessionSuggestionState): void {
    const turn = state.completedTurn;
    if (
      turn === undefined ||
      state.requests >= MAX_REQUESTS_PER_TURN ||
      state.controller !== undefined ||
      !this.enabled() ||
      !turnHasPredictionInput(session, turn)
    ) {
      return;
    }
    const controller = new AbortController();
    state.controller = controller;
    state.requests += 1;
    void this.runGeneration(session, state, controller);
  }

  private async runGeneration(
    session: Session,
    state: SessionSuggestionState,
    controller: AbortController,
  ): Promise<void> {
    try {
      const turns = selectRecentTurns(session.deriveMessages(), MAX_HISTORY_TURNS);
      const prompt = buildSuggestionPrompt(turns, state.texts);
      if (prompt === "") {
        this.finish(state, controller, "");
        return;
      }
      const route = await resolveSuggestionRoute(
        this.ctx.llm,
        session,
        controller.signal,
        live(this.config.model, ""),
      );
      if (route === undefined) {
        this.finish(state, controller, "");
        return;
      }
      const text = await generateSuggestion(
        this.ctx.llm,
        route,
        prompt,
        session.id,
        controller.signal,
      );
      this.finish(state, controller, text);
    } catch (error) {
      if (!controller.signal.aborted) {
        this.ctx.logger.debug(
          `prompt-suggestions: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      this.finish(state, controller, "");
    }
  }

  private finish(state: SessionSuggestionState, controller: AbortController, text: string): void {
    if (state.controller !== controller) return;
    state.controller = undefined;
    if (text !== "" && !state.texts.includes(text)) state.texts = [...state.texts, text];
    this.notify(state);
  }

  private cancel(state: SessionSuggestionState): void {
    state.controller?.abort();
    state.controller = undefined;
  }

  /** Forget the previous reply's suggestions. */
  private reset(state: SessionSuggestionState, completedTurn: number | undefined): void {
    this.cancel(state);
    // Rotate current watchers to priorWatchers on turn/start so tabs closed
    // abruptly before this turn cannot pin the next generation, while a live
    // tab that explicitly leaves during the turn still clears `watched`.
    if (completedTurn === undefined) {
      state.priorWatchers.clear();
      for (const id of state.watchers) state.priorWatchers.add(id);
      state.watchers.clear();
    }
    state.completedTurn = completedTurn;
    state.texts = [];
    state.requests = 0;
    this.notify(state);
  }

  private notify(state: SessionSuggestionState): void {
    const waiters = [...state.waiters];
    state.waiters.clear();
    for (const waiter of waiters) waiter();
  }

  private waitForChange(
    state: SessionSuggestionState,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (): void => {
        if (settled) return;
        settled = true;
        state.waiters.delete(done);
        signal.removeEventListener("abort", done);
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      };
      state.waiters.add(done);
      signal.addEventListener("abort", done, { once: true });
      timer = setTimeout(done, timeoutMs);
    });
  }
}
