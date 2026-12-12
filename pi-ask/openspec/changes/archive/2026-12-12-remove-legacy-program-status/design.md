# Design

## Context

Pi 1.10.0 documents blocked questions in docs/tui.md and dist/core/extensions/types.d.ts. The existing controller detects option access through a getter and wraps render; src/index.ts also registers status tracking on every host.

## Goals / Non-Goals

**Goals:** Let Pi own the question status from first display through dismissal. Remove the legacy dev alias and all dedicated test paths.

**Non-Goals:** Changing peers, keymaps, notification channels, configuration migration, question content or non-TUI behavior.

## Decisions

Pass a plain blocked option with the existing waiting message to ctx.ui.custom. Remove the getter, render wrapper, manual restoration and event subscriptions rather than probing host versions. Keep native PTY coverage on the pinned CLI. Remove only fallback-specific tests and the alternate-host selector. Refresh the root lockfile with npm and check all Pi workspace resolutions; do not edit historical changelogs or unrelated changes.

## Risks / Trade-offs

Hosts without native support lose synthetic blocked status. Explain the Pi 1.5.0 status requirement in the package README and release note without imposing an install-time minimum. Verify the supported path under resize, Escape and disabled program status; keep ignoring retired osc7501 configuration entries as specified.
