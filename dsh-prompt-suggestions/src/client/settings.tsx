import { useEffect, useRef, useState } from "react";
import { Switch } from "@deepseek-ai/dsh-client-ui-primitives";

import type { ModelGroup, ModelsFace, SettingsFace } from "./contracts.ts";
import { NS } from "./contracts.ts";
import { clientService } from "./context.ts";
import type { Translate } from "./dictionary.ts";
import { setEnabled } from "./enabled.ts";
import type { SuggestionSettings } from "./settings-client.ts";
import { readSettings } from "./settings-client.ts";
import { settingsStyles } from "./styles.ts";

/** The user-editable values of the row. */
type Values = Pick<SuggestionSettings, "enabled" | "model">;

/** Catalog entries for the picker, keeping a saved model the catalog no longer lists. */
function modelOptions(groups: readonly ModelGroup[], saved: string): readonly ModelGroup[] {
  const usable = groups.filter((group) => group.models.length > 0);
  if (
    saved === "" ||
    usable.some((group) => group.models.some((model) => `${group.id}/${model.id}` === saved))
  ) {
    return usable;
  }
  const slash = saved.indexOf("/");
  return [{ id: saved.slice(0, slash), models: [{ id: saved.slice(slash + 1) }] }, ...usable];
}

/**
 * General settings row for the global enable switch and the suggestion model.
 *
 * Each control saves immediately through the revision-guarded Host settings
 * service. A conflict reloads the accepted values before another write; a
 * read-only profile and a missing settings surface render inert with status
 * text instead of failing the whole settings page.
 * @param props - bound translator.
 * @returns the settings row.
 */
export function SettingsItem({ t }: { readonly t: Translate }): JSX.Element {
  const [values, setValues] = useState<Values>({ enabled: true, model: "" });
  const [groups, setGroups] = useState<readonly ModelGroup[]>([]);
  const [found, setFound] = useState(false);
  const [writable, setWritable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const revisionRef = useRef<number | undefined>(undefined);
  const savedRef = useRef<Values>(values);
  const savingRef = useRef(false);

  const applyState = (state: SuggestionSettings): void => {
    revisionRef.current = state.revision;
    savedRef.current = { enabled: state.enabled, model: state.model };
    setValues(savedRef.current);
    setFound(state.found);
    setWritable(state.writable);
    if (state.found) setEnabled(state.enabled);
  };

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const face = clientService<SettingsFace>("remote.settings");
        if (face === undefined) throw new Error(t("failed"));
        const state = await readSettings(face);
        if (cancelled) return;
        applyState(state);
        if (!state.found) setStatus(t("failed"));
        else if (!state.writable) setStatus(t("readonly"));
      } catch (error) {
        if (!cancelled) setStatus(error instanceof Error ? error.message : t("failed"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    // Without a catalog the picker still offers the conversation's own model.
    void clientService<ModelsFace>("remote.models")
      ?.catalog()
      .then((catalog) => {
        if (!cancelled && catalog.ok) setGroups(catalog.value.groups);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (patch: Partial<Values>): Promise<void> => {
    if (loading || savingRef.current || !writable || !found) return;
    const face = clientService<SettingsFace>("remote.settings");
    if (face === undefined) {
      setStatus(t("failed"));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setStatus("");
    const next = { ...savedRef.current, ...patch };
    setValues(next);
    try {
      const result = await face.update(NS, patch, revisionRef.current);
      if (result.ok) {
        revisionRef.current = result.value.revision;
        savedRef.current = { ...next, ...result.value.value };
        setValues(savedRef.current);
        setEnabled(savedRef.current.enabled);
        setStatus(t("saved"));
      } else if (result.error?.code === "settings/conflict") {
        // No further write may bypass the revision guard until a reload lands.
        setWritable(false);
        try {
          const latest = await readSettings(face);
          applyState(latest);
          setStatus(t("conflict"));
        } catch {
          setStatus(t("failed"));
        }
      } else {
        throw new Error(result.error?.message ?? t("failed"));
      }
    } catch (error) {
      setValues(savedRef.current);
      setStatus(error instanceof Error ? error.message : t("failed"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const { enabled, model } = values;
  const locked = loading || saving || !writable || !found;
  const feedback =
    status !== "" ? status : saving ? t("saving") : t(enabled ? "hint" : "disabledHint");
  const tone =
    status === t("saved") || saving ? "success" : status === t("readonly") ? "info" : "error";
  return (
    <section
      className="dsh-prompt-suggestions"
      aria-label={t("label")}
      aria-busy={loading || saving}
    >
      <style>{settingsStyles}</style>
      <div className="dsh-prompt-suggestions-header">
        <div className="dsh-prompt-suggestions-heading">
          <h3 className="dsh-prompt-suggestions-title">{t("label")}</h3>
          <p className="dsh-prompt-suggestions-description">{t("description")}</p>
        </div>
        <Switch
          checked={enabled}
          disabled={locked}
          label={t("switch")}
          onChange={(next) => void save({ enabled: next })}
        />
      </div>
      <label className="dsh-prompt-suggestions-model">
        <span>{t("model")}</span>
        <select
          className="dsh-prompt-suggestions-select"
          value={model}
          disabled={locked || !enabled}
          onChange={(event) => void save({ model: event.target.value })}
        >
          <option value="">{t("sameModel")}</option>
          {modelOptions(groups, model).map((group) => (
            <optgroup key={group.id} label={group.name ?? group.id}>
              {group.models.map((item) => (
                <option key={item.id} value={`${group.id}/${item.id}`}>
                  {item.name ?? item.id}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="dsh-prompt-suggestions-feedback">
        {status === "" && !saving ? (
          <p className="dsh-prompt-suggestions-hint">{feedback}</p>
        ) : (
          <p
            role="status"
            aria-live="polite"
            className="dsh-prompt-suggestions-status"
            data-tone={tone}
          >
            {feedback}
          </p>
        )}
      </div>
    </section>
  );
}
