# Design

## Change

`SpeedControl` in `src/client/control.tsx` currently branches on `compact` in three places:

1. renders `<span className="better-tps-pill">` instead of `<button>` (so no click handler);
2. omits the extra inline fields (`metricsOf`);
3. gates the dialog mount with `open && !compact`.

The fix removes the first and third branches: the pill is always a `<button>` with `aria-haspopup="dialog"`, `aria-expanded={open}` and the existing `onClick={() => setOpen(!open)}`, and the dialog is mounted whenever `open` is true. `compact` keeps only its effect on which fields are shown inline, so the status line still shows just TPS and TTFT while the dialog shows the full detail.

## Why this is safe

- The dialog is already self-contained (popover top layer + CSS anchor) and does not depend on the extra inline fields.
- The compact pill's content is the same `content` node; only the wrapper changes from `span` to `button`. Button styling already exists (`button.better-tps-pill`).
- No other component reads `compact`.

## Tests

`test/client-control.test.ts` already switches to Compact and asserts `[data-composer-stat="activity"] button` count is 0; it will assert the button exists and that clicking it opens the "Speed and latency" dialog (English label) with the session details, and that Escape closes it. That test fails against the old code (no button) and passes after the fix.
