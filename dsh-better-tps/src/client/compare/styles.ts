/** The page sits in DSH's Settings, so sizes and card surfaces follow the pages beside it. */
export const PAGE_STYLES = `
.better-tps-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 720px;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
}
.better-tps-page h2 { margin: 0; font-size: 18px; line-height: 26px; font-weight: 500; }
.better-tps-page h3 { margin: 4px 0 -8px; font-size: 13px; font-weight: 400; }
.better-tps-page p { margin: 0; color: var(--dsw-alias-label-tertiary); }
.better-tps-page h2 + p { margin-top: -8px; }
.better-tps-page small { font-size: 12px; font-weight: 400; color: var(--dsw-alias-label-tertiary); }
.better-tps-page button { font: inherit; color: inherit; cursor: pointer; }
.better-tps-page p button { padding: 0; border: 0; background: none; color: var(--dsw-alias-link); }
.better-tps-page .better-tps-icon { width: 12px; height: 12px; flex: none; }
.better-tps-page[aria-busy="true"] .better-tps-card { opacity: 0.6; }
.better-tps-filters {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.better-tps-filters > div {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-alias-bg-module-platform);
}
.better-tps-filters button {
  padding: 5px 12px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: none;
  color: var(--dsw-alias-label-secondary);
}
.better-tps-filters button[aria-pressed="true"] {
  background: var(--dsw-alias-bg-base);
  box-shadow: 0 0 0 0.5px var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
}
.better-tps-period { position: relative; display: inline-flex; align-items: center; }
.better-tps-period select {
  appearance: none;
  padding: 7px 32px 7px 12px;
  border: 0;
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-alias-bg-module-platform);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.better-tps-period option { background: var(--dsw-alias-bg-base); }
.better-tps-period .better-tps-icon { position: absolute; right: 12px; pointer-events: none; }
.better-tps-key { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.better-tps-key span { display: inline-flex; align-items: center; gap: 6px; }
.better-tps-key b, .better-tps-key i { position: relative; width: 16px; height: 8px; }
.better-tps-key b { border-radius: 4px; }
.better-tps-key b, .better-tps-range b { background: var(--dsw-alias-state-business-primary); }
.better-tps-card {
  margin: 0;
  padding: 0 16px;
  list-style: none;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}
.better-tps-card > li { padding: 14px 0; }
.better-tps-card > li + li { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.better-tps-model { display: flex; align-items: baseline; gap: 8px; }
.better-tps-model strong { font-size: 14px; line-height: 22px; font-weight: 500; overflow-wrap: anywhere; }
.better-tps-model > span { margin-left: auto; font-size: 16px; line-height: 22px; font-weight: 500; white-space: nowrap; }
.better-tps-range {
  position: relative;
  height: 8px;
  margin: 8px 0;
  border-radius: 4px;
  background: var(--dsw-alias-bg-module-platform);
}
.better-tps-range b { position: absolute; inset: 0 auto 0 0; border-radius: 4px; }
.better-tps-range i { position: absolute; top: 0; height: 8px; }
/* The range is a line with a cap at each end. */
.better-tps-range i::before, .better-tps-key i::before {
  content: "";
  position: absolute;
  inset: 0;
  border: solid var(--dsw-alias-label-primary);
  border-width: 0 1.5px;
}
.better-tps-range i::after, .better-tps-key i::after {
  content: "";
  position: absolute;
  top: 3.25px;
  left: 0;
  width: 100%;
  height: 1.5px;
  background: var(--dsw-alias-label-primary);
}
.better-tps-facts { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.better-tps-facts em { font-style: normal; color: var(--dsw-alias-label-secondary); }
.better-tps-facts button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: -6px -8px -6px auto;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: none;
  color: var(--dsw-alias-label-secondary);
}
.better-tps-facts button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.better-tps-facts button[aria-expanded="true"] .better-tps-icon { transform: rotate(180deg); }
.better-tps-others > li { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 12px 0; color: var(--dsw-alias-label-secondary); }
.better-tps-others > li > span { overflow-wrap: anywhere; }
.better-tps-others > li > small { text-align: right; }
.better-tps-details { margin-top: 12px; padding: 12px 14px; border-radius: 12px; background: var(--dsw-alias-bg-module-platform); }
.better-tps-details dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin: 14px 0 0; }
.better-tps-details dt { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.better-tps-details dd { margin: 0; }
.better-tps-chart { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.better-tps-chart figcaption { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; margin-bottom: 14px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); }
.better-tps-chart figcaption span { color: var(--dsw-alias-label-secondary); }
.better-tps-plot { position: relative; height: 104px; margin: 0 6px 8px 34px; touch-action: pan-y; }
.better-tps-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.better-tps-plot polyline { fill: none; stroke: var(--dsw-alias-state-business-primary); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.better-tps-plot > i {
  position: absolute;
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  margin: 0 0 -5px -5px;
  border: 2px solid var(--dsw-alias-bg-base);
  border-radius: 50%;
  background: var(--dsw-alias-state-business-primary);
}
.better-tps-tick { position: absolute; right: 0; left: 0; border-bottom: 1px solid var(--dsw-alias-border-l2); }
.better-tps-tick span { position: absolute; right: 100%; bottom: -8px; margin-right: 8px; white-space: nowrap; }
.better-tps-days { display: flex; justify-content: space-between; margin: 0 0 0 34px; }
`;
