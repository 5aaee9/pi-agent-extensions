# Design

## Context

DSH 0.3.0-rc.4 renders its speed in the `activity` entry of the `conversation.composer.dock` slot (`dsh-client-ui-chat`, `StatsPills.tsx`). The value is `decodeTokens / decodeMs` from the `sessionStats` projection, summed over the whole log. The README of that package documents replacement: register the same `id` and `order` with a lower `priority`.

Three facts about the host shape this design:

- Every `assistant/message` and `assistant/attempt` event embeds the complete model stream with a millisecond Host timestamp per fragment.
- The browser receives the same fragments live, with the same Host timestamps, through the session's event source.
- A projection unit folds the whole durable log on the Host, is checkpointed by DSH, and delivers its value to the browser.

`pi-tps` measures live in memory and then saves its own records, because Pi does not keep fragment timing. DSH does, so averages and totals can be recomputed from the log. The detailed records are still stored, so they can be read without replaying a session.

## Goals / Non-Goals

**Goals:** the measurement method of `pi-tps`, adapted to DSH's event log; a drop-in replacement for the built-in control; correct figures for existing sessions.

**Non-Goals:** see "Not included" in `proposal.md`.

## Decisions

### Host projection for history, browser for live values

A projection unit `betterTps` folds the log into per-model averages, calibration ratios and the latest serving model. The browser reads it with `useProjection` and measures only the request in flight from the event source.

Measuring everything in the browser was rejected: the browser holds only a page of history. Measuring live on the Host was rejected: it needs a new push channel for data the browser already has.

### One measurement module, two drivers

One module without host or DOM imports takes `(time, chunk)` pairs. The projection feeds it a recorded stream; the browser feeds it live fragments. Both therefore apply the same rules, and settled figures cannot depend on whether a page was open.

### Averages belong to the model of the latest request

The projection reads the route from `request/context`, which DSH logs whenever the route changes. Selecting another model while idle therefore changes the figure only when that model serves a request. `pi-tps` switches immediately.

### Calibration stays inside the session

Ratios are part of the projection state. This keeps the fold deterministic and avoids `pi-tps`'s shared calibration files and their concurrency rules. The cost is that a model's first request in a session shows uncalibrated live values. Settled figures use provider usage and are unaffected.

### Reasoning counts are usually missing

Neither model adapter shipped with DSH 0.3.0-rc.4 (`dsh-llm-deepseek`, `dsh-llm-pi-ai`) fills `reasoningTokens`; Pi does report it. The plugin does not guess the missing count. When reasoning is streamed or its block is reported, TPS divides all output tokens by thinking plus output time and needs no separate count. When a provider neither streams, signals nor itemises its reasoning, TPS reads too high, as in `pi-tps`.

A usage count that includes unseen reasoning would also spoil the live estimate of later requests. Calibration samples that cannot be attributed are therefore discarded rather than corrected.

### Records use the storage service, not the session log

`pi-tps` appends its records to the session file. DSH reserves that for its own packages: an event type it does not know makes the log unreadable unless marked ignorable, and the function that writes the marker is closed to other plugins. The plugin therefore opens the storage domain `better_tps` with one document per session. When a turn ends it takes the finished record from the projection, so stored and displayed figures agree. Turns that ran before installation count in averages and totals but get no record.

The storage service loads all documents of a domain at startup. A request entry takes about 600 bytes, so this is acceptable without a retention rule; the README says where the files are.

### Batches use a 1 ms tolerance

DSH timestamps are whole milliseconds, so fragments of one network read can differ by 1 ms. Fragments at most 1 ms apart are one batch. A real stream that keeps every gap at or below 1 ms would be classed as a burst; it would then show throughput.

### The control keeps the built-in figures it displaces

Replacing the entry removes its counts and dialog too. The plugin reads turns, steps, LLM time and tool time from `sessionStats` and the display mode from the `ui-chat` settings, and renders with its own markup and DSH's theme variables, as DSH advises plugins to. The dialog uses the browser's popover layer, so the bundle imports nothing but React. The icons are copied from DSH's MIT-licensed set because plugins cannot import them; `LICENSE` names their copyright holder.

### Licence

`pi-tps` is AGPL-3.0-only; this repository is MIT. The method and its thresholds are reused; code and specification text are not. The author of this design has read the `pi-tps` source, so this is an independent rewrite and not a clean-room one. The README credits `pi-tps`. The owner chose this over porting the code, which would need permission from its copyright holder or an AGPL licence for this package.

## Risks / Trade-offs

- [The slot, projection or event-source contracts change in a DSH prerelease] → Pin the hosts exactly for tests, limit `engines.dsh` to the tested line, and cover replacement and live updates in a real `dsh web` page.
- [Estimating tokens for a very long log on first open costs Host time] → Fold once per event and rely on DSH's checkpoint. Folding 1,000 requests with 1.5 million fragments took about 0.6 s.
- [An exception stops a projection for the session] → Validate each record and skip what cannot be read.
- [Host timestamps come from a wall clock] → Treat negative gaps as zero. A forward clock jump during a request can still distort that request.
- [Another plugin replaces the same control] → DSH renders the lowest priority; the README states the conflict.

## Migration Plan

Install with `dsh plugin --profile <profile> add @indexyz/dsh-better-tps` and restart the Harness. Removing the package and reloading restores the built-in control. No data needs migration; stored records stay in `storages/better_tps/` until deleted.
