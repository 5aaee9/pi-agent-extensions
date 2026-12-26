# Design

## Context

See `proposal.md` — Why. DSH records each stream fragment with a whole-millisecond `Date.now()` timestamp. `dsh-better-tps` measures a request from that stream in `src/shared/meter.ts`; the Host projection replays session events through the same meter, and the browser feeds live chunks into it. The old meter trims 300 ms startup and stall backlogs from primary TPS and requires 1 s of settled output. Existing sessions have no persisted summary basis to migrate: their streams are re-measured when the projection rebuilds, while the per-turn documents in `storages/better_tps/` hold the old summary shape used by the model speed page.

## Goals / Non-Goals

**Goals:** match the observable sustained-delivery rules of `pi-tps` 0.5.0 within DSH's millisecond resolution; keep old stored records readable; keep projection and browser live figures driven by one measurement module.

**Non-Goals:** no event-bus status statistics, percentiles or coverage (DSH has no equivalent event-bus surface); no storage rewrite; no new configuration, command or dependency; no sub-millisecond timestamp source beyond changing DSH itself.

## Decisions

### Millisecond arrival batches and evidence

A batch anchors at its first fragment and accepts same-phase fragments less than 1 ms after that anchor. With whole-millisecond timestamps this means fragments in the same millisecond merge; a fragment in the next millisecond starts a new batch and counts as a separated arrival. The evidence rules (five batches, four separated gaps covering at least half the span, 50 ms minimum span, 32 timed tokens or a 1 s span) are implemented with their original fractional threshold internally, so any distinct millisecond qualifies as separated.

The one rule that cannot be preserved is distinguishing sub-millisecond steady delivery from a client queue drain: both look like millisecond-spaced batches in DSH. The README states this limit rather than inventing timing data. Phase changes occur around reasoning blocks, matching the reference rule that text and tool-call phases without intervening reasoning share a visible phase.

### One delivery accumulator, three outputs

`src/shared/meter.ts` keeps finalized visible and thinking batches, bounded to the trailing live window, plus cumulative evidence. From that state it derives:

- **Sustained sample:** inclusive timing from the TTFT boundary when the leading streamed thinking block meets thinking evidence, otherwise visible delivery from the end of the opening visible batch to the last visible delta. Stalls stay in sustained time; only the opening batch's share of positive arrival estimates is removed from the timing numerator. This sample drives live TPS and the primary settled TPS.
- **Active diagnostic:** the previous adaptive backlog filter, fed finalized visible batches, runs only for settlement of `activeTps`. It starts a 300 ms window at each phase opening and after each stall, extends it in 100 ms steps up to 1.5 s when arrivals exceed 2.5 times the established pace (or a drop rule without a reference), and is withheld unless at least 1 s of retained evidence remains. It never changes the primary rate, burst checks or calibration.
- **Phase diagnostics:** output span and stalls stay separate; `outputTps`, `thinkingTps`, `endToEndTps` and `stallRatio` are stored as diagnostics. Bursts suppress TPS, active, output and thinking rates.

Live TPS uses the trailing 5 s window (or the selected origin if shorter), prorates a batch across the window edge and counts silence; cumulative evidence guards burst rate before window clipping. Leading open streamed thinking shows calibrated thinking tokens over thinking time once it qualifies; hidden open thinking shows none. After observed thinking without inclusive timing, live visible speed uses raw estimates while display totals keep calibration.

### Usage, calibration and burst rules

Reported positive output is preferred; otherwise calibrated estimates are used and flagged estimated. Positive reported reasoning becomes the breakdown; reasoning is capped at output, and invalid numbers are absent. With a breakdown, visible timing subtracts it; without one after observed thinking, speed uses raw visible estimates while billing keeps reported totals. Calibration samples use visible usage over raw visible estimate when a positive breakdown exists, otherwise output over all streamed estimates, and are skipped when any reasoning block was hidden without a breakdown or when the request is a burst, aborted or estimated.

Bursts are `few-batches` (at least 50 visible tokens with no separated gap or fewer than five batches spanning under 50 ms) or `rate` (over 10 000 timed tok/s with enough visible or timed tokens). The old `cluster` rule is removed. Settled bursts and settled non-burst replies without sustained TPS but with at least 50 visible tokens record `throughputTps` over total request time; that fallback feeds the throughput average only.

### Record schema compatibility

New records write `burst: boolean` plus `burstReason: "few-batches" | "rate" | null`, `rateBasis: "sustained"`, `generationMs`, `generatedTokens`, `activeTps`, `endToEndTps` and `stallRatio`; unavailable new fields are null. The zod record schema preprocesses old entries whose `burst` is a string or null into the new fields (a legacy `cluster` maps to burst true with no reason) and defaults missing new fields to null. The storage domain version stays 1 so existing documents open without migration; the projection's `stateVersion` is bumped so any saved projection checkpoint rebuilds under the new measurement shape.

### Projection, averages and comparison

The projection continues to recompute averages from replayed session streams, so sessions recorded before the plugin update gain sustained measurements from the same log. Completed requests feed TPS when positive, otherwise fallback throughput when positive, plus TTFT. For stored records, the model speed page filters TPS, output-TPS and thinking-TPS spreads to `rateBasis === "sustained"`; unmarked legacy records still count requests, TTFT, stalls and bursts. The dialog and control label the lightning-marked fallback as throughput rather than burst throughput.

## Risks / Trade-offs

- [Millisecond timestamps cannot reject a sub-millisecond queue drain] → Keep the documented DSH-resolution limitation and test millisecond-spaced evidence instead of pretending sub-millisecond fidelity.
- [Old stored speeds disappear from the model speed rankings] → Intentional migration to a different basis; requests and TTFT remain comparable, and new requests repopulate speed figures.
- [Sustained TPS changes for existing sessions] → Expected consequence of the basis change; projection recomputation makes reloads deterministic.
- [Burst rate guard above 10 000 tok/s is sensitive to real-time scheduling] → Test with short millisecond-separated bursts and generous bounds; avoid assertions that require exact wall-clock pacing.
