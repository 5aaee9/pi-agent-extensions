/**
 * Client styles. Only --dsw-alias-* / documented surface tokens (with fallbacks)
 * so light and dark themes follow the host without plugin-specific state.
 */
export const STYLES = `
.retry-pill{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;max-width:100%;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));font:inherit;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer}
.retry-pill:hover,.retry-pill[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.retry-pill:focus-visible{outline:var(--dsw-focus-ring-width,1px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:1px}
.retry-pill[data-state="active"]{color:var(--dsw-alias-brand-primary)}
.retry-pill svg{flex:none;width:14px;height:14px;stroke-width:1}
.retry-pill[data-state="active"] svg{animation:retry-spin 1.2s linear infinite}
@keyframes retry-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.retry-pill[data-state="active"] svg{animation:none}}
.retry-dialog{position:fixed;inset:auto;bottom:calc(anchor(top) + 8px);left:anchor(left);position-try-fallbacks:--retry-window;box-sizing:border-box;width:min(420px,calc(100vw - 24px));max-height:calc(100dvh - 80px);margin:0;padding:16px;overflow-y:auto;border:0;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2));backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));font-size:12px;font-variant-numeric:tabular-nums;line-height:18px;text-align:left;white-space:normal}
@position-try --retry-window{left:auto;right:12px}
.retry-dialog header{display:flex;justify-content:space-between;gap:16px;color:var(--dsw-alias-label-primary);font-weight:500}
.retry-dialog header small{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));font-weight:400;text-align:right}
.retry-dialog .retry-rule{margin:8px 0 10px;border-top:.5px solid var(--dsw-alias-border-l2)}
.retry-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column}
.retry-row{padding:10px 0}
.retry-row + .retry-row{border-top:.5px solid var(--dsw-alias-border-l2)}
.retry-row-head{display:flex;align-items:baseline;gap:8px;min-width:0}
.retry-row-head strong{color:var(--dsw-alias-label-primary);font-weight:500}
.retry-row-code{color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.retry-row-head time{margin-left:auto;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));flex:none}
.retry-row-message{margin:4px 0 0;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.retry-row-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.retry-chip{display:inline-flex;align-items:center;padding:0 6px;border-radius:var(--dsw-radius-sm);border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));font-size:11px;line-height:18px}
.retry-chip[data-state="scheduled"],.retry-chip[data-state="started"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.retry-chip[data-state="succeeded"]{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.retry-chip[data-state="failed"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.retry-empty{margin:10px 0 0;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary))}
.retry-open-settings{display:flex;justify-content:space-between;align-items:center;width:100%;margin-top:14px;padding:12px 0 0;border:0;border-top:.5px solid var(--dsw-alias-border-l2);background:none;color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
.retry-open-settings:hover{color:var(--dsw-alias-brand-primary)}
.retry-open-settings:focus-visible{outline:var(--dsw-focus-ring-width,1px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px}
/* Settings page */
.retry-page{display:flex;flex-direction:column;gap:12px;max-width:720px;color:var(--dsw-alias-label-primary)}
.retry-title{color:var(--dsw-alias-label-primary);margin:0;font-size:18px;font-weight:600}
.retry-intro{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));margin:0;font-size:13px}
.retry-hint{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));margin:0;font-size:12px;line-height:18px}
.retry-section-title{margin:8px 0 0;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600;line-height:22px}
.retry-card{border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l1));background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1));border-radius:var(--dsw-radius-xl,12px);padding:12px 14px;display:flex;flex-direction:column;gap:12px}
.retry-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.retry-tile{display:flex;flex-direction:column;gap:2px;min-width:0;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px)}
.retry-tile small{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));font-size:12px;line-height:18px}
.retry-tile strong{color:var(--dsw-alias-label-primary);font-size:20px;font-weight:500;line-height:26px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.retry-tile .retry-tile-reason{font-size:12px;line-height:18px;font-weight:400;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;white-space:normal}
.retry-chart{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.retry-chart-row{display:grid;grid-template-columns:64px minmax(0,1fr) 28px;align-items:center;gap:8px;font-size:12px;line-height:18px}
.retry-chart-row small{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary))}
.retry-chart-bar{height:8px;border-radius:4px;background:var(--dsw-alias-border-l2);overflow:hidden}
.retry-chart-bar b{display:block;height:100%;border-radius:4px;background:var(--dsw-alias-brand-primary)}
.retry-chart-row strong{text-align:right;font-weight:500;font-variant-numeric:tabular-nums}
.retry-field{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.retry-field-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.retry-field-label{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:22px}
.retry-input{box-sizing:border-box;height:32px;width:120px;min-width:0;padding:0 8px;border:.5px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;text-align:right;font-variant-numeric:tabular-nums}
.retry-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary))}
.retry-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}
.retry-input:disabled{opacity:.6}
.retry-input-wide{width:100%;text-align:left}
.retry-codes{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.retry-code-token{display:inline-flex;align-items:center;gap:4px;padding:0 4px 0 8px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);font-size:12px;line-height:24px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.retry-code-token button{border:0;background:none;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));cursor:pointer;font:inherit;line-height:1;padding:2px 4px;border-radius:4px}
.retry-code-token button:hover{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.retry-code-add{height:26px;width:140px;text-align:left;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.retry-switch{box-sizing:border-box;position:relative;flex:none;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));cursor:pointer;transition:background .15s ease}
.retry-switch::after{content:"";display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform .15s ease}
.retry-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.retry-switch[aria-checked="true"]::after{transform:translateX(16px)}
.retry-switch:focus-visible{outline:var(--dsw-focus-ring-width,1px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px}
.retry-switch:disabled{opacity:.5;cursor:default}
.retry-actions{display:flex;gap:8px;align-items:center}
.retry-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-md,8px);background:0 0;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;cursor:pointer}
.retry-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid,var(--dsw-alias-bg-layer-2))}
.retry-button:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary))}
.retry-button:disabled{opacity:.4;cursor:default}
.retry-button-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));border-color:transparent;color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base))}
.retry-button-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-brand-primary))}
.retry-notice{margin:0;font-size:12px;line-height:18px}
.retry-notice-error{color:var(--dsw-alias-state-error-primary)}
.retry-notice-success{color:var(--dsw-alias-state-success-primary)}
.retry-notice-warn{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary))}
.retry-crash{max-height:220px;overflow:auto;margin:0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,10px);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:18px;white-space:pre-wrap;word-break:break-word}
@media (max-width:600px){.retry-tiles{grid-template-columns:1fr}}
`;
