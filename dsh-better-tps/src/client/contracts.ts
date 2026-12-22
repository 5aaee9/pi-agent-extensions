/**
 * The host services and slot props this browser half uses. DSH's client packages
 * are not a stable module API for plugins, so their relevant parts are declared
 * here instead of imported.
 */
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import type { StreamChunk } from "@deepseek-ai/dsh-llm";

import type { BetterTpsView } from "../shared/telemetry.ts";
import type { TextKey } from "./dictionary.ts";

/** Locale namespace, also the prefix of this package's class names. */
export const NS = "better-tps";

export interface Observable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

/** One model chunk shown before its message is stored. */
interface LiveChunkEvent {
  readonly type: "assistant/live-chunk";
  readonly time: number;
  readonly data: { readonly turn: number; readonly step: number; readonly chunk: StreamChunk };
}

export interface EventEntry {
  readonly event: SessionEvent | LiveChunkEvent;
}

/** The loaded part of a session's events and what last changed in it. */
export interface EventWindow {
  readonly entries: readonly EventEntry[];
  readonly change:
    | { readonly kind: "replace" | "prepend" | "append"; readonly entries: readonly EventEntry[] }
    | { readonly kind: "settle-assistant"; readonly entry?: EventEntry };
}

export interface SessionsFace {
  binding(sessionId: string): { readonly eventSource: Observable<EventWindow> } | undefined;
}

/** The part of DSH's own chat settings that selects compact or detailed statistics. */
export interface ChatSettings {
  readonly value?: { readonly performanceUsage?: "compact" | "detailed" } | undefined;
}

/** The figures of DSH's `sessionStats` projection shown in the dialog. */
export interface SessionStats {
  readonly turns: number;
  readonly steps: number;
  readonly llmMs: number;
  readonly toolMs: number;
}

interface Projections {
  readonly betterTps: BetterTpsView;
  readonly sessionStats: SessionStats;
}

export type Translate = (
  key: TextKey,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** Props of an entry in the row under the composer. */
export interface DockProps {
  readonly sessionId: string;
  readonly useProjection: <K extends keyof Projections>(key: K) => Projections[K] | undefined;
  readonly t: Translate;
}

/** The browser half of DSH's Connection, which carries calls to the host half. */
export interface ConnectionFace {
  readonly rpc: {
    call(
      channel: string,
      method: string,
      payload: unknown,
    ): Promise<{ ok: true; value: unknown } | { ok: false; error?: { message?: string } }>;
  };
}

/** An entry of a slot, as far as the settings shell's own store is reached through it. */
interface SlotEntry {
  readonly store?: {
    readonly spec?: { readonly actions?: Readonly<Record<string, unknown>> };
    create(): { readonly actions?: Readonly<Record<string, (id: string) => void>> };
  };
}

/** The plugin context this half receives from the module loader. */
export interface ClientContext {
  effect(effect: () => unknown, label?: string): unknown;
  readonly locale: {
    register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void;
    bind(namespace: string): Translate;
  };
  readonly slots: {
    inject(slot: string, register: () => unknown): unknown;
    register<Props = DockProps>(
      options: Readonly<Record<string, unknown>>,
      render: (props: Props) => unknown,
    ): unknown;
    entries?(slot: string): readonly SlotEntry[];
  };
  readonly connection: ConnectionFace;
  readonly sessions: SessionsFace;
  readonly configForms: { get(entryId: string): Observable<ChatSettings> };
}
