# Proposal

## Why

The speed DSH shows under the composer is one whole-session quotient: all output tokens divided by all time from the first token to the finished message. It has no live value, mixes every model used in the session, counts network stalls as generation time, and reads far too high when a provider hides its reasoning or a proxy delivers a reply in one piece. `pi-tps` in ZeroClover/pi-extensions solves the same problem for Pi with a per-request measurement; DSH users need an equivalent.

## What Changes

- Add the package `dsh-better-tps/`, published as `@indexyz/dsh-better-tps`.
- Replace DSH's built-in `activity` control under the composer with a status line that carries what `pi-tps` shows, built from HTML elements and DSH's icons instead of terminal characters: live tokens per second (TPS) and time to first token (TTFT) beside the serving model's averages while a request runs, the turn's progress while tools run, and averages with session totals between turns.
- Keep the figures the built-in control had: turn and step counts, LLM time and tool time move to its dialog.
- Measure each request from the timestamped stream DSH already records: thinking included, stalls and buffered backlogs excluded, and burst deliveries reported as throughput instead of TPS.
- Keep smoothed TPS and TTFT averages per provider and model, computed from the session log, so existing sessions get figures as soon as the plugin is installed.
- Store one record per turn with the detailed figures of each request, the data `pi-tps` keeps in Pi's session file.
- Leave the DSH "Performance & usage" setting in charge of compact or detailed display.

Not included: a settings page, configurable colours, a toggle command, cost display, calibration shared between sessions, and changes to the per-step speed in the Trajectory view or the experimental Stats view.

## Capabilities

### New Capabilities

- `request-measurement`: timing, token counting, live and settled TPS, stalls, bursts and calibration of one model request.
- `model-averages`: which requests feed the per-model averages and how the averages survive reloads.
- `telemetry-records`: what is stored about each turn and request, and where.
- `tps-readout`: what the composer control and its dialog show in each state.

### Modified Capabilities

None; this is a new package.

## Impact

- New directory `dsh-better-tps/`, a root `workspaces` entry, a root README row, the lockfile, and one release intent.
- Two runtime dependencies: `tokenx` (MIT), which estimates tokens before the provider reports usage, and `zod` (MIT), which DSH's projection and storage contracts require for schemas.
- One JSON document per session under the DSH home's `storages/better_tps/`.
- Depends on the DSH projection registry, the session event stream, and the `conversation.composer.dock` slot of DSH 0.3.
- `pi-tps` is licensed AGPL-3.0-only and this repository is MIT. The plugin uses its measurement method but none of its code or specification text; see `design.md`, "Licence".
