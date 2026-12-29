---
"@indexyz/pi-ask": patch
---

Prevent auto-submit from leaving the TUI form in a completed zombie state on non-finishing navigation, complete RPC remote flows synchronously on settlement so concurrent or post-timeout submits cannot be acknowledged and dropped, remove the duplicate RPC dialog timeout that could swallow `timedOut: true`, and honor the tool's `AbortSignal` in TUI mode.
