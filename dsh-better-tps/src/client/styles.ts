/** The pill and panel follow the control this one replaces, so they match their neighbours. */
export const STYLES = `
.better-tps {
  display: inline-flex;
  min-width: 0;
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
}
.better-tps-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  max-width: 100%;
  padding: 1px 8px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-variant-numeric: tabular-nums;
  line-height: inherit;
  white-space: nowrap;
}
button.better-tps-pill { cursor: pointer; }
button.better-tps-pill:hover,
button.better-tps-pill[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover); }
.better-tps-icon {
  width: 14px;
  height: 14px;
  flex: none;
  stroke-width: 1;
}
.better-tps-icon[data-icon="busy"] { animation: better-tps-spin 1s linear infinite; }
.better-tps-icon[data-icon="stopped"] { color: var(--dsw-alias-state-error-primary); }
@keyframes better-tps-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .better-tps-icon[data-icon="busy"] { animation: none; }
}
/* One line high: a figure that does not fit wraps out of sight as a whole. */
.better-tps-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  min-width: 0;
  height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  overflow: hidden;
}
.better-tps-metric, .better-tps-average {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 4px;
}
.better-tps-average { gap: 3px; }
.better-tps-metric strong {
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.better-tps small { font-size: 11px; }
@media (max-width: 600px) {
  .better-tps-metrics { column-gap: 8px; }
  .better-tps-metrics .better-tps-unit,
  .better-tps-metrics strong ~ .better-tps-average { display: none; }
}
.better-tps strong[data-tone="good"] { color: var(--dsw-alias-state-success-primary); }
.better-tps strong[data-tone="warning"] { color: var(--dsw-alias-state-warn-primary); }
.better-tps strong[data-tone="bad"] { color: var(--dsw-alias-state-error-primary); }
.better-tps-dialog {
  position: fixed;
  inset: auto;
  bottom: calc(anchor(top) + 8px);
  left: anchor(left);
  position-try-fallbacks: --better-tps-window;
  box-sizing: border-box;
  width: min(340px, calc(100vw - 24px));
  max-height: calc(100dvh - 80px);
  margin: 0;
  padding: 16px;
  overflow-y: auto;
  border: 0;
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-specific-menu);
  backdrop-filter: var(--dsw-menu-backdrop-filter);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  box-shadow: var(--dsw-elevation-prominent);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 18px;
  text-align: left;
  white-space: normal;
}
@position-try --better-tps-window { left: auto; right: 12px; }
.better-tps-dialog header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.better-tps-dialog header small {
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-tertiary);
  font-weight: 400;
  text-align: right;
}
.better-tps-tiles {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}
.better-tps-tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
}
.better-tps-tile-label, .better-tps-dialog dt {
  display: flex;
  align-items: center;
  gap: 6px;
}
.better-tps-tile-value {
  display: flex;
  align-items: baseline;
  gap: 4px;
}
.better-tps-tile-value strong {
  color: var(--dsw-alias-label-primary);
  font-size: 20px;
  font-weight: 500;
  line-height: 26px;
}
.better-tps-bar {
  position: relative;
  height: 4px;
  margin: 2px 0;
  border-radius: 2px;
  background: var(--dsw-alias-border-l2);
}
.better-tps-bar span {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--dsw-alias-label-tertiary);
  transition: width 0.25s linear;
}
.better-tps-bar [data-tone="good"] { background: var(--dsw-alias-state-success-primary); }
.better-tps-bar [data-tone="warning"] { background: var(--dsw-alias-state-warn-primary); }
.better-tps-bar [data-tone="bad"] { background: var(--dsw-alias-state-error-primary); }
.better-tps-bar i {
  position: absolute;
  top: -2px;
  width: 1px;
  height: 8px;
  background: var(--dsw-alias-label-primary);
}
.better-tps-usual {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 12px;
  margin: 8px 0 0;
  padding: 8px 10px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-module-platform);
}
.better-tps-usual span span { color: var(--dsw-alias-label-primary); }
.better-tps-usual strong { font-weight: 500; }
.better-tps-compare {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  margin-top: 14px;
  padding: 12px 0 0;
  border: 0;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
  background: none;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  cursor: pointer;
}
.better-tps-dialog h4 {
  margin: 14px 0 6px;
  color: var(--dsw-alias-label-primary);
  font-size: inherit;
  font-weight: 500;
}
.better-tps-dialog dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 16px;
  margin: 0;
}
.better-tps-dialog dd {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  text-align: right;
}
`;
