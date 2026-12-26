# Tasks

## 1. Sustained measurement core

- [x] 1.1 Replace the backlog-trimmed measurement in `src/shared/meter.ts` (and any new shared delivery module) with sustained visible/thinking timing, millisecond-resolution arrival batches, evidence gates, stall accounting, burst guards, throughput fallback, diagnostics and calibration updates; verify `npm run typecheck --workspace @indexyz/dsh-better-tps`.
- [x] 1.2 Update and extend host-plane measurement tests for sustained delivery, evidence, short streams, stalls, fallback throughput, thinking basis and burst rules; verify `npm run test --workspace @indexyz/dsh-better-tps -- test/measurement.test.ts`.

## 2. Records, projection and averages

- [x] 2.1 Evolve `src/shared/telemetry.ts` request schemas with the new sustained fields and legacy burst decoding, and update projection aggregation and state version in `src/host/projection.ts` for sustained TPS and fallback throughput averages; verify `npm run test --workspace @indexyz/dsh-better-tps -- test/session.test.ts`.
- [x] 2.2 Update session tests for record shape, fallback averages, throughput-only readout and legacy stored records; verify `npm run test --workspace @indexyz/dsh-better-tps -- test/session.test.ts`.

## 3. Model speed page and readout

- [x] 3.1 Restrict comparison speed spreads to sustained-marked records, keep legacy request/TTFT/stall counts, and update the throughput labels in `src/client/` and `src/host/comparison.ts`; verify `npm run test --workspace @indexyz/dsh-better-tps -- test/model-speed.test.ts test/client-status.test.ts test/client-control.test.ts`.
- [x] 3.2 Update `README.md` for sustained delivery, evidence, fallback throughput, burst rules, stored record fields, legacy records and the millisecond limitation; verify the documented development commands and `npx oxfmt --check dsh-better-tps`.

## 4. Verification and release decision

- [x] 4.1 Run the full package verification from the repository root: `npx oxfmt dsh-better-tps .changeset`, `npx oxfmt --check dsh-better-tps .changeset`, `npx oxlint --deny-warnings dsh-better-tps`, `npm run check --workspace @indexyz/dsh-better-tps`, `npm run test:e2e -- --package @indexyz/dsh-better-tps`.
- [x] 4.2 Record a release intent for `@indexyz/dsh-better-tps` with a user-facing summary and verify `npm run change:status` parses it and names only this package.

## Workflow follow-up

- Sync delta specs into `openspec/specs/` and archive the change after implementation and verification.
- Once committed on a branch, run `npm run release:gate -- --base origin/main --head HEAD` as CI does.
