/**
 * The host services and slot props this browser half uses. DSH's client
 * packages are not a stable module API for plugins, so their relevant parts
 * are declared here instead of imported.
 */
import type { RetryPolicyInput } from "../shared/policy.ts";
import type { RetryView } from "../shared/view.ts";
import type { TextKey } from "./dictionary.ts";

/** Locale namespace, also the prefix of this package's class names. */
export const NS = "retry";

export type Translate = (
  key: TextKey,
  values?: Readonly<Record<string, string | number>>,
) => string;

export interface Observable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

/** Values the Host serves for the projections this UI reads. */
interface Projections {
  readonly dshRetry: RetryView;
}

/** One row of the client session list, as far as the Settings page reads it. */
export interface SessionListRow {
  readonly id: string;
  readonly retainedBy?: { readonly mainView?: number };
}

/** The session list state the global `useSessions` hook selects over. */
export interface SessionsListState {
  readonly byId: Readonly<Record<string, SessionListRow>>;
  readonly projectionsBySession: Readonly<
    Record<string, { readonly values?: Readonly<Record<string, unknown>> } | undefined>
  >;
}

/** Selector hook over the client session list (a root standard prop). */
export type UseSessions = <Selected>(selector: (state: SessionsListState) => Selected) => Selected;

/** Props of an entry in the row under the composer. */
export interface DockProps {
  readonly sessionId: string;
  readonly useProjection: <K extends keyof Projections>(key: K) => Projections[K] | undefined;
  readonly t: Translate;
}

/** Props the settings section receives. */
export interface SectionProps {
  readonly t: Translate;
  readonly useProjection?: <K extends keyof Projections>(key: K) => Projections[K] | undefined;
  /** Root-scope standard prop: the session list with retained projections. */
  readonly useSessions?: UseSessions;
}

/** An entry of a slot, as far as the settings shell's own store is reached through it. */
interface SlotEntry {
  readonly store?: {
    readonly spec?: { readonly actions?: Readonly<Record<string, unknown>> };
    create(): { readonly actions?: Readonly<Record<string, (id: string) => void>> };
  };
}

interface RemoteError {
  readonly code?: string;
  readonly message?: string;
}

/** Envelope every Remote namespace method answers with. */
type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error?: RemoteError };

/** One settings namespace as the Host reports it. */
export interface NamespaceView {
  /** The Loader entry id, which writes must address verbatim. */
  readonly ns: string;
  readonly revision?: number;
  readonly value?: RetryPolicyInput;
}

/** Body of `settings.describe()`. */
export interface SettingsDescribe {
  readonly writable?: boolean;
  readonly namespaces?: readonly NamespaceView[];
}

/** One field edit inside a settings namespace. */
export interface SettingsOp {
  readonly op: "set" | "unset";
  readonly path: readonly string[];
  readonly value?: unknown;
}

/** The `settings` Remote namespace face this page writes through. */
export interface SettingsNamespace {
  describe(): Promise<RemoteResult<SettingsDescribe>>;
  update(
    ns: string,
    patch: Record<string, unknown>,
    revision?: number,
  ): Promise<RemoteResult<NamespaceView>>;
  mutate(
    ns: string,
    ops: readonly SettingsOp[],
    revision?: number,
  ): Promise<RemoteResult<NamespaceView>>;
}

/** The plugin context the browser half receives from the module loader. */
export interface ClientContext {
  effect(effect: () => unknown, label?: string): unknown;
  get<T>(name: string): T | undefined;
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
}
