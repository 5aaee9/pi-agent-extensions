# Tasks

## 1. Native status only

- [x] 1.1 Pass the plain blocked question option, delete legacy tracking and restoration, and check that no direct OSC 7501 writer or fallback subscriptions remain. Keep OSC 9 and 777 notifications.
- [x] 1.2 Remove the legacy host alias, selectors and dedicated tests. Keep node-pty. Refresh the npm lockfile, verify Pi pins and unchanged peer ranges, inspect shared pi-ai resolution and run the native 1.10.0 PTY tests including resize, cancellation and opt-out.

## 2. Documentation and verification

- [x] 2.1 Update both READMEs, docs/pi and the obsolete scripts/e2e/pi/rehearse.ts comment. Remove the expired sentence and scenario in the root openspec/specs/real-environment-testing/spec.md as documentation cleanup, outside the package delta; validate it from the root. Record one minor pi-ask intent and check references and formatting.
- [x] 2.2 Run the scoped package checks, packaged host load and Pi end-to-end suite. Record the results and validate the OpenSpec change.
