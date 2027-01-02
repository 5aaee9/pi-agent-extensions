import * as React from "react";

import type { Translate } from "../contracts.ts";
import { formatDay } from "../format.ts";
import type { RetryView } from "../../shared/view.ts";

/** Session overview: totals, last failure, and a per-day bar chart of retries. */
export function Overview({
  view,
  t,
  locale,
}: {
  readonly view: RetryView;
  readonly t: Translate;
  readonly locale: string;
}): React.ReactElement {
  const total = view.totals.retries;
  const days = Object.entries(view.totals.byDay).sort(([a], [b]) => a.localeCompare(b));
  const max = Math.max(1, ...days.map(([, count]) => count));
  return (
    <div className="retry-card" data-retry-overview>
      <div className="retry-tiles">
        <div className="retry-tile">
          <small>{t("totalRetries")}</small>
          <strong data-retry-total>{total}</strong>
        </div>
        <div className="retry-tile">
          <small>{t("turnsAffected")}</small>
          <strong>{view.totals.turns}</strong>
        </div>
        <div className="retry-tile">
          <small>{t("lastFailure")}</small>
          {view.lastFailure === null ? (
            <span className="retry-tile-reason">–</span>
          ) : (
            <span className="retry-tile-reason" data-retry-last-failure>
              <code>{view.lastFailure.code}</code>
              <span> · </span>
              <span>{view.lastFailure.message}</span>
            </span>
          )}
        </div>
      </div>
      {total === 0 ? (
        <p className="retry-hint" data-retry-empty>
          {t("noRetries")}
        </p>
      ) : (
        days.length > 0 && (
          <>
            <span className="retry-hint">{t("perDay")}</span>
            <ul className="retry-chart" data-retry-chart>
              {days.map(([day, count]) => (
                <li key={day} className="retry-chart-row">
                  <small>{formatDay(day, locale)}</small>
                  <span className="retry-chart-bar" aria-hidden>
                    <b style={{ width: `${String(Math.round((count / max) * 100))}%` }} />
                  </span>
                  <strong>{count}</strong>
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </div>
  );
}
