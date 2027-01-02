import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import type { NamespaceView, SectionProps, SettingsOp, Translate } from "../contracts.ts";
import { Overview } from "./overview.tsx";
import { messageOf, pickNamespace, settingsFace } from "../services.ts";
import {
  changedFields,
  draftOf,
  validateDraft,
  type PolicyDraft,
  type PolicyState,
} from "./state.ts";
import { DEFAULT_POLICY, type RetryPolicyInput } from "../../shared/policy.ts";
import { EMPTY_RETRY_VIEW, type RetryView } from "../../shared/view.ts";

const NS = "retry";

const DEFAULTS = {
  enabled: DEFAULT_POLICY.enabled,
  maxRetries: DEFAULT_POLICY.maxRetries,
  maxElapsedMs: DEFAULT_POLICY.maxElapsedMs,
  initialDelayMs: DEFAULT_POLICY.initialDelayMs,
  multiplier: DEFAULT_POLICY.multiplier,
  maxDelayMs: DEFAULT_POLICY.maxDelayMs,
  jitterRatio: DEFAULT_POLICY.jitterRatio,
  retryableCodes: [...DEFAULT_POLICY.retryableCodes],
} as const;

type Notice = { readonly kind: "success" | "warn" | "error"; readonly text: string } | null;

function stateFrom(view: NamespaceView | undefined, writable: unknown): PolicyState {
  const saved: RetryPolicyInput = { ...view?.value };
  const merged = { ...DEFAULTS, ...saved };
  return {
    ns: view?.ns ?? NS,
    revision: view?.revision,
    writable: writable !== false,
    enabled: merged.enabled ?? DEFAULTS.enabled,
    draft: draftOf(merged, DEFAULTS),
    saved,
  };
}

/** One labelled numeric field. */
function Field({
  label,
  fieldKey,
  value,
  error,
  disabled,
  step,
  onChange,
  t,
}: {
  readonly label: string;
  readonly fieldKey: keyof PolicyDraft;
  readonly value: string;
  readonly error: string | undefined;
  readonly disabled: boolean;
  readonly step?: string;
  readonly onChange: (key: keyof PolicyDraft, value: string) => void;
  readonly t: Translate;
}): React.ReactElement {
  const id = `retry-field-${fieldKey}`;
  return (
    <div className="retry-field">
      <label className="retry-field-text" htmlFor={id}>
        <span className="retry-field-label">{label}</span>
        {error !== undefined && (
          <span className="retry-notice retry-notice-error" role="alert">
            {t("invalid")}
          </span>
        )}
      </label>
      <input
        id={id}
        className="retry-input"
        inputMode="decimal"
        value={value}
        step={step}
        disabled={disabled}
        aria-invalid={error !== undefined}
        aria-label={label}
        onChange={(event) => onChange(fieldKey, event.target.value)}
      />
    </div>
  );
}

/** Read the view for the session retained by the main view from the global list state. */
function mainSessionView(useSessions: SectionProps["useSessions"]): RetryView | undefined {
  if (useSessions === undefined) return undefined;
  return useSessions((state) => {
    const currentId = Object.values(state.byId).find(
      (row) => (row.retainedBy?.mainView ?? 0) > 0,
    )?.id;
    return currentId === undefined
      ? undefined
      : state.projectionsBySession[currentId]?.values?.["dshRetry"];
  }) as RetryView | undefined;
}

/** The Retry settings section: session overview + editable policy. */
export function RetryPage({ t, useProjection, useSessions }: SectionProps): React.ReactElement {
  const projected = useProjection?.("dshRetry");
  const view: RetryView = projected ?? mainSessionView(useSessions) ?? EMPTY_RETRY_VIEW;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [state, setState] = useState<PolicyState | null>(null);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [codeDraft, setCodeDraft] = useState("");
  const locale = typeof navigator !== "undefined" ? navigator.language : "en";

  const applyView = useCallback((next: NamespaceView | undefined, writable: unknown) => {
    setState(stateFrom(next, writable));
    setErrors({});
  }, []);

  const load = useCallback(async () => {
    const settings = settingsFace();
    if (settings === undefined) {
      setStatus("error");
      return;
    }
    setStatus("loading");
    try {
      const response = await settings.describe();
      if (!response.ok) {
        setStatus("error");
        setNotice({
          kind: "error",
          text: t("errorPrefix", { message: response.error?.message ?? "unknown" }),
        });
        return;
      }
      const view = pickNamespace(response.value);
      if (view === undefined) {
        setStatus("error");
        return;
      }
      applyView(view, response.value.writable);
      setStatus("ready");
    } catch (error) {
      setStatus("error");
      setNotice({ kind: "error", text: t("errorPrefix", { message: messageOf(error) }) });
    }
  }, [applyView, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state === null) {
    return (
      <section className="retry-page" aria-busy={status === "loading"}>
        <h2 className="retry-title">{t("pageTitle")}</h2>
        <p className="retry-intro">{t("pageIntro")}</p>
        <p className="retry-hint" role="status">
          {status === "loading" ? t("loading") : t("failed")}
        </p>
        {notice !== null && (
          <p className="retry-notice retry-notice-error" role="alert">
            {notice.text}
          </p>
        )}
      </section>
    );
  }

  const readOnly = !state.writable;
  const disabled = busy || readOnly;
  const setField = (key: keyof PolicyDraft, value: string): void => {
    setState((current) =>
      current === null ? current : { ...current, draft: { ...current.draft, [key]: value } },
    );
  };
  const setEnabled = (next: boolean): void => {
    setState((current) => (current === null ? current : { ...current, enabled: next }));
  };
  const addCode = (): void => {
    const code = codeDraft.trim();
    if (code === "" || state.draft.retryableCodes.includes(code)) {
      setCodeDraft("");
      return;
    }
    setState((current) =>
      current === null
        ? current
        : {
            ...current,
            draft: { ...current.draft, retryableCodes: [...current.draft.retryableCodes, code] },
          },
    );
    setCodeDraft("");
  };
  const removeCode = (code: string): void => {
    setState((current) =>
      current === null
        ? current
        : {
            ...current,
            draft: {
              ...current.draft,
              retryableCodes: current.draft.retryableCodes.filter((c) => c !== code),
            },
          },
    );
  };

  const save = async (): Promise<void> => {
    const settings = settingsFace();
    if (settings === undefined) return;
    const result = validateDraft(state.draft, state.enabled);
    if (Object.keys(result.fields).length > 0 || result.form !== undefined) {
      setErrors(result.fields);
      setNotice({ kind: "error", text: t("invalid") });
      return;
    }
    const changed = changedFields(state);
    const ops: SettingsOp[] = Object.entries(changed).map(([key, value]) => ({
      op: "set" as const,
      path: [key],
      value,
    }));
    if (ops.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await settings.mutate(state.ns, ops, state.revision);
      if (response.ok) {
        applyView(response.value, state.writable);
        setNotice({ kind: "success", text: t("saved") });
        return;
      }
      if (response.error?.code === "settings/conflict") {
        setNotice({ kind: "warn", text: t("conflict") });
        await load();
        return;
      }
      setNotice({
        kind: "error",
        text: t("errorPrefix", { message: response.error?.message ?? "unknown" }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: t("errorPrefix", { message: messageOf(error) }) });
    } finally {
      setBusy(false);
    }
  };

  const dirty = Object.keys(changedFields(state)).length > 0;
  return (
    <section className="retry-page" aria-busy={status === "loading"}>
      <h2 className="retry-title">{t("pageTitle")}</h2>
      <p className="retry-intro">{t("pageIntro")}</p>

      <h3 className="retry-section-title">{t("sessionSection")}</h3>
      <Overview view={view} t={t} locale={locale} />

      <h3 className="retry-section-title">{t("policySection")}</h3>
      {readOnly && (
        <p className="retry-hint" data-retry-readonly>
          {t("readOnly")}
        </p>
      )}
      <div className="retry-card" data-retry-form>
        <div className="retry-field">
          <span className="retry-field-text">
            <span className="retry-field-label">{t("enabled")}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={state.enabled ? "true" : "false"}
            aria-label={t("enabled")}
            className="retry-switch"
            disabled={disabled}
            onClick={() => setEnabled(!state.enabled)}
          />
        </div>
        <Field
          label={t("maxRetries")}
          fieldKey="maxRetries"
          value={state.draft.maxRetries}
          error={errors["maxRetries"]}
          disabled={disabled}
          step="1"
          onChange={setField}
          t={t}
        />
        <Field
          label={t("maxElapsedMs")}
          fieldKey="maxElapsedMs"
          value={state.draft.maxElapsedMs}
          error={errors["maxElapsedMs"]}
          disabled={disabled}
          onChange={setField}
          t={t}
        />
        <Field
          label={t("initialDelayMs")}
          fieldKey="initialDelayMs"
          value={state.draft.initialDelayMs}
          error={errors["initialDelayMs"]}
          disabled={disabled}
          onChange={setField}
          t={t}
        />
        <Field
          label={t("multiplier")}
          fieldKey="multiplier"
          value={state.draft.multiplier}
          error={errors["multiplier"]}
          disabled={disabled}
          onChange={setField}
          t={t}
        />
        <Field
          label={t("maxDelayMs")}
          fieldKey="maxDelayMs"
          value={state.draft.maxDelayMs}
          error={errors["maxDelayMs"]}
          disabled={disabled}
          onChange={setField}
          t={t}
        />
        <Field
          label={t("jitterRatio")}
          fieldKey="jitterRatio"
          value={state.draft.jitterRatio}
          error={errors["jitterRatio"]}
          disabled={disabled}
          onChange={setField}
          t={t}
        />
        <div className="retry-field">
          <span className="retry-field-label">{t("retryableCodes")}</span>
          <div className="retry-codes">
            {state.draft.retryableCodes.map((code) => (
              <span key={code} className="retry-code-token">
                {code}
                <button
                  type="button"
                  aria-label={t("removeCode", { code })}
                  disabled={disabled}
                  onClick={() => removeCode(code)}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              className="retry-input retry-code-add"
              placeholder={t("addCode")}
              aria-label={t("retryableCodes")}
              value={codeDraft}
              disabled={disabled}
              onChange={(event) => setCodeDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addCode();
                }
              }}
            />
          </div>
        </div>
      </div>
      <div className="retry-actions">
        <button
          type="button"
          className="retry-button retry-button-primary"
          disabled={disabled || !dirty}
          onClick={() => void save()}
        >
          {busy ? t("saving") : t("save")}
        </button>
        <button
          type="button"
          className="retry-button"
          disabled={disabled || !dirty}
          onClick={() => void load()}
        >
          {t("cancel")}
        </button>
      </div>
      {notice !== null && (
        <p
          className={`retry-notice retry-notice-${notice.kind}`}
          role={notice.kind === "error" ? "alert" : "status"}
          data-retry-notice
        >
          {notice.text}
        </p>
      )}
    </section>
  );
}
