import { useCallback, useId, useState, type CSSProperties, type ReactNode } from "react";

import { RetryDialog } from "./dialog.tsx";
import type { DockProps, Translate } from "./contracts.ts";
import { STYLES } from "./styles.ts";
import { EMPTY_RETRY_VIEW } from "../shared/view.ts";

/** Circular-arrow retry glyph. */
function RetryIcon(): ReactNode {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.75" />
      <path d="M13.4 2.6v3h-3" />
    </svg>
  );
}

/** The retry pill: live count while active, quiet total with history, nothing otherwise. */
export function RetryPill({
  useProjection,
  openSettings,
  t,
}: DockProps & { readonly openSettings: (() => void) | undefined }): ReactNode {
  const view = useProjection("dshRetry") ?? EMPTY_RETRY_VIEW;
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const anchorName = `--retry-pill-${useId().replaceAll(/[^\w-]/g, "")}`;

  const active = view.active;
  if (active === null && view.entries.length === 0) return null;
  const label =
    active !== null
      ? t("retrying", { retry: active.retry, max: active.maxRetries })
      : t("retried", { count: view.entries.length });
  const title =
    active !== null
      ? t("pillActiveTitle", { retry: active.retry, max: active.maxRetries })
      : t("pillIdleTitle", { count: view.entries.length });

  return (
    <span className="retry-pill-wrap" data-retry-pill style={{ anchorName } as CSSProperties}>
      <style>{STYLES}</style>
      <button
        type="button"
        className="retry-pill"
        data-state={active !== null ? "active" : "idle"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={title}
        title={title}
        onClick={() => setOpen(!open)}
      >
        <RetryIcon />
        <span>{label}</span>
      </button>
      {open && (
        <RetryDialog
          view={view}
          onClose={close}
          openSettings={openSettings}
          anchorName={anchorName}
          t={t}
        />
      )}
    </span>
  );
}

export type { Translate };
