# Proposal

## Why

`pi-tps` 0.5.0 replaced its backlog-trimmed generation rate with sustained client-delivery timing: fast short replies can be rated, pauses lower the rate, and only responses with too little timing evidence fall back to throughput. `dsh-better-tps` still measures with the older rules: it trims opening and stall backlogs from live and settled TPS, needs at least 1 s of output, marks a mid-stream flush as a `cluster` burst, and shows `- TPS` for an unrated reply with 50 or more tokens instead of a throughput fallback. Its model speed page also still treats stored records from the old basis as ordinary speed samples.

## What Changes

- Measure live and settled TPS from sustained delivery timestamps: exclude only the opening arrival batch, count pauses and later thinking time, rate short streams with enough timing evidence, and keep the adaptive backlog filter only as the separate `activeTps` diagnostic.
- Replace burst detection with the new guards: `few-batches` for a reply with at least 50 visible tokens that has no separated arrivals or fewer than five batches over a short span, and `rate` above 10 000 tok/s with enough visible or timed-thinking tokens. Remove the `cluster` burst reason from new records.
- **BREAKING** for the stored request record: record the sustained timing basis (`rateBasis: "sustained"`), `generationMs`, `generatedTokens`, `activeTps`, `endToEndTps` and `stallRatio`; represent `burst` as a boolean with `burstReason`; and record `throughputTps` for settled bursts and unrated replies with at least 50 visible tokens. Stored records without the sustained marker remain readable and still count for requests, TTFT, stalls and totals, but no longer supply speed samples or model speed rankings.
- Keep DSH's millisecond timestamp resolution: fragments in the same millisecond and phase share a batch, and distinct milliseconds count as separated arrivals. The sub-millisecond evidence guard that distinguishes a real 0.5 ms stream from a queue drain cannot be observed from DSH timestamps, so its limitation is documented instead of guessed.
- Update the model speed page, dictionaries, README and specs for the new basis, burst rules, throughput fallback and legacy record reading; revise and extend host and web-plane tests.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `request-measurement`: sustained delivery timing, evidence rules, burst detection, throughput fallback, diagnostics and calibration on the new basis.
- `model-averages`: throughput fallback feeds the fallback average for non-burst unrated requests as well as bursts.
- `telemetry-records`: new request record fields, burst representation and compatibility with older stored records.
- `tps-readout`: burst-marker and throughput wording now cover any unrated reply, not bursts only.
- `model-comparison`: speed rankings and speed diagnostics use sustained-marked records only; legacy records still count requests and TTFT.

## Impact

- Shared measurement and telemetry modules under `src/shared/`, projection aggregation under `src/host/projection.ts`, comparison summarisation and the model speed page under `src/host/comparison.ts` and `src/client/`.
- Stored session documents under `better_tps/` remain at storage domain version 1; old records are decoded through a compatibility transform.
- Existing host-plane, measurement, session, client and model speed tests change, with new scenarios for sustained delivery, evidence, fallback and legacy records.
- No new dependency, configuration key, command or host capability.
