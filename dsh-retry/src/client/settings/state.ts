/**
 * Edit state for the Retry Settings page: loads the row config through the
 * Host settings service, stages drafts, validates the same policy rules the
 * plugin enforces at load, and writes only the changed volatile fields.
 *
 * @module @indexyz/dsh-retry/client/settings/state
 */
import type { RetryPolicyInput } from "../../shared/policy.ts";
import { resolvePolicy } from "../../shared/policy.ts";

/** Editable fields, all as text inputs except `enabled` and the code list. */
export interface PolicyDraft {
  readonly maxRetries: string;
  readonly maxElapsedMs: string;
  readonly initialDelayMs: string;
  readonly multiplier: string;
  readonly maxDelayMs: string;
  readonly jitterRatio: string;
  readonly retryableCodes: readonly string[];
}

export interface PolicyState {
  /** The settings namespace the Host reported; writes address it verbatim. */
  readonly ns: string;
  readonly revision?: number;
  readonly writable: boolean;
  readonly enabled: boolean;
  readonly draft: PolicyDraft;
  /** The resolved values this state was loaded from; used to compute the changed set. */
  readonly saved: RetryPolicyInput;
}

/** A failed field or whole-form validation message key. */
export interface DraftErrors {
  readonly fields: Readonly<Record<string, string>>;
  readonly form?: string;
}

/** Draft text for a loaded value; omitted fields show the default. */
export function draftOf(
  saved: RetryPolicyInput,
  defaults: Required<RetryPolicyInput>,
): PolicyDraft {
  return {
    maxRetries: String(saved.maxRetries ?? defaults.maxRetries),
    maxElapsedMs: String(saved.maxElapsedMs ?? defaults.maxElapsedMs),
    initialDelayMs: String(saved.initialDelayMs ?? defaults.initialDelayMs),
    multiplier: String(saved.multiplier ?? defaults.multiplier),
    maxDelayMs: String(saved.maxDelayMs ?? defaults.maxDelayMs),
    jitterRatio: String(saved.jitterRatio ?? defaults.jitterRatio),
    retryableCodes: [...(saved.retryableCodes ?? defaults.retryableCodes)],
  };
}

/** Parse a numeric draft; blank or non-numeric yields NaN so validation reports it. */
function num(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

/** Convert a draft into untrusted input values for the shared validator. */
export function inputOf(draft: PolicyDraft, enabled: boolean): Record<string, unknown> {
  return {
    enabled,
    maxRetries: num(draft.maxRetries),
    maxElapsedMs: num(draft.maxElapsedMs),
    initialDelayMs: num(draft.initialDelayMs),
    multiplier: num(draft.multiplier),
    maxDelayMs: num(draft.maxDelayMs),
    jitterRatio: num(draft.jitterRatio),
    retryableCodes: draft.retryableCodes,
  };
}

/**
 * Validate the draft with the package's own policy rules and map any thrown
 * message to its field key.
 */
export function validateDraft(draft: PolicyDraft, enabled: boolean): DraftErrors {
  const input = inputOf(draft, enabled);
  try {
    resolvePolicy(input as RetryPolicyInput);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const match = /^retry\.([A-Za-z]+)/.exec(message);
    const field = match?.[1];
    return field === undefined
      ? { fields: {}, form: message }
      : { fields: { [field]: message }, form: message };
  }
  const fields: Record<string, string> = {};
  // Numeric fields are strings in the form; a non-numeric entry yields NaN and
  // must be reported as invalid for its own field.
  for (const [key, raw] of Object.entries({
    maxRetries: draft.maxRetries,
    maxElapsedMs: draft.maxElapsedMs,
    initialDelayMs: draft.initialDelayMs,
    multiplier: draft.multiplier,
    maxDelayMs: draft.maxDelayMs,
    jitterRatio: draft.jitterRatio,
  })) {
    if (raw.trim() === "" || !Number.isFinite(Number(raw)))
      fields[key] = `retry.${key} must be a number`;
  }
  if (Object.keys(fields).length > 0) return { fields, form: "invalid" };
  return { fields: {} };
}

/** The changed fields between the loaded policy and the current draft. Never
 * throws: a draft that is not yet a valid policy still reports its dirty
 * fields so the Save button enables and validation runs on click. */
export function changedFields(
  state: PolicyState,
): Partial<Record<keyof RetryPolicyInput, unknown>> {
  if (Object.keys(validateDraft(state.draft, state.enabled).fields).length > 0) {
    return {
      [Object.keys(validateDraft(state.draft, state.enabled).fields)[0] ?? "invalid"]: true,
    };
  }
  const saved = resolvePolicy(state.saved);
  const changed: Partial<Record<keyof RetryPolicyInput, unknown>> = {};
  if (state.enabled !== saved.enabled) changed.enabled = state.enabled;

  const numeric: ReadonlyArray<readonly [keyof PolicyDraft, number]> = [
    ["maxRetries", saved.maxRetries],
    ["maxElapsedMs", saved.maxElapsedMs],
    ["initialDelayMs", saved.initialDelayMs],
    ["multiplier", saved.multiplier],
    ["maxDelayMs", saved.maxDelayMs],
    ["jitterRatio", saved.jitterRatio],
  ];
  for (const [key, savedValue] of numeric) {
    const raw = state.draft[key];
    const value = Number(raw);
    // A non-numeric draft counts as changed so validation can report it on save.
    if (!Number.isFinite(value) || value !== savedValue) changed[key] = value;
  }
  const codes = [...state.draft.retryableCodes];
  if (JSON.stringify(codes) !== JSON.stringify(saved.retryableCodes)) {
    changed.retryableCodes = codes;
  }
  return changed;
}
