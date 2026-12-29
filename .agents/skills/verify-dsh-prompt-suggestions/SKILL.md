---
name: verify-dsh-prompt-suggestions
description: Formally model-check the asynchronous client/host suggestion query, retry, and cancellation protocol in dsh-prompt-suggestions using TLA+ and TLC. Use when editing dsh-prompt-suggestions/src/host/engine.ts, dsh-prompt-suggestions/src/client/overlay.tsx, or dsh-prompt-suggestions/src/client/query.ts, or when reviewing changes to suggestion polling, abort handling, or turn lifecycle races.
---

# Verify `dsh-prompt-suggestions` async query and cancellation protocol

Run TLC against the TLA+ specification in `dsh-prompt-suggestions/formal/PromptSuggestions.tla` whenever a change touches the suggestion query, retry, turn-reset, or cancellation state machine.

## Coverage and sync commit

- **Sync commit SHA**: `1eae35f6be0b5856f2dd153c9aed9dba733c19d1`
- **Covered files and functions**:
  - `dsh-prompt-suggestions/src/host/engine.ts`: `SuggestionEngine.observe`, `SuggestionEngine.request` (`watcherId`, `leave`, `another`, `anotherWait`), `SuggestionEngine.startGeneration`, `SuggestionEngine.runGeneration`, `SuggestionEngine.finish`, `SuggestionEngine.cancel`, `SuggestionEngine.reset`, `SuggestionEngine.notify`, `SuggestionEngine.waitForChange`, `replyOf`
  - `dsh-prompt-suggestions/src/host/route.ts`: `handleSuggestionRequest` (`watcherId`, `leave`, `another`, `anotherWait` parsing)
  - `dsh-prompt-suggestions/src/client/overlay.tsx`: `SuggestionOverlay` (`lifetimeRef` + `watcherRef` abort/leave effect, query effect and `latest` guard, `hide()`, `next()` for Down Arrow)
  - `dsh-prompt-suggestions/src/client/query.ts`: `awaitSuggestion` (`pending` retry loop, `RETRY_MS` sleep, and `anotherWait` retries), `leaveSuggestion`

Check whether covered files drifted after the sync commit before you trust a pass:

```bash
git log --oneline 1eae35f6be0b5856f2dd153c9aed9dba733c19d1..HEAD -- \
  dsh-prompt-suggestions/src/host/engine.ts \
  dsh-prompt-suggestions/src/host/route.ts \
  dsh-prompt-suggestions/src/client/overlay.tsx \
  dsh-prompt-suggestions/src/client/query.ts
```

Move the sync commit SHA forward in both this file and `dsh-prompt-suggestions/formal/PromptSuggestions.tla` only after you confirm that every action, guard, and variable in the model matches the code at the new commit.

## Properties checked

1. `GenerationMatchesHostState`: The Host runs a suggestion generation only for an eligible completed turn, never while a turn is running, and never above `MAX_REQUESTS_PER_TURN`. Breaking this burns model calls on invalid turns or exceeds the four-call turn budget.
2. `NoStaleSuggestionDisplayed`: A page never paints a suggestion while closed, blank, or running, and never paints an older turn's suggestion after observing the latest completed turn. Breaking this flashes stale ghost text into the composer.
3. `NoLostSuggestionForOpenPage`: Once a watched turn completes and an open page that never dismissed suggestions finishes its post-turn query with no newer turn started, the page receives that turn's suggestion instead of settling on `none`. Breaking this makes suggestions silently disappear after a reply completes.
4. `NoOrphanGenerationAfterAllPagesLeave`: Once every open page leaves after parking a query on an in-flight generation, the Host cancels the generation. Breaking this leaks model calls until their 30-second deadline.

## How to run

Requires `java` on `PATH` and Node `>=22.19.0`. The runner downloads pinned `tla2tools.jar` `v1.8.0` (verified by SHA-256) into the user cache outside this checkout, or uses `TLA2TOOLS_JAR` for offline runs.

Run all configurations:

```bash
node dsh-prompt-suggestions/formal/verify.ts
```

Run one configuration:

```bash
node dsh-prompt-suggestions/formal/verify.ts --config single
node dsh-prompt-suggestions/formal/verify.ts --config multi
node dsh-prompt-suggestions/formal/verify.ts --config another
```

Read every TLC result with the pstack `/statechart` skill so counterexamples appear as shortest paths in plain words and passing models appear as state charts without requiring the reader to learn TLA+.

## Baseline

- `--config single` (`Pages = {"p1"}`, `MaxTurns = 2`, `MaxRequestsPerTurn = 2`, `WaitForMountWatch = TRUE`, `ModelAnother = FALSE`): **PASS** (93,209 states generated, 18,239 distinct states, depth 21).
- `--config multi` (`Pages = {"p1", "p2"}`, `MaxTurns = 1`, `MaxRequestsPerTurn = 2`, `WaitForMountWatch = TRUE`, `ModelAnother = FALSE`): **PASS** (6,905 states generated, 1,398 distinct states, depth 20).
- `--config another` (`Pages = {"p1"}`, `MaxTurns = 2`, `MaxRequestsPerTurn = 2`, `WaitForMountWatch = TRUE`, `ModelAnother = TRUE`): **PASS** (530,115 states generated, 97,821 distinct states, depth 31), including decoupled waiter wake-up (`woken`) and repeated Down Arrow presses past `MaxRequestsPerTurn`.

All four safety invariants and deadlock checks hold across all three configurations. Do not weaken any invariant if a future change introduces a failure.

## Distinguish a real bug from a modeling error

When TLC reports a counterexample:

1. Map every action in the shortest trace back to the exact line in `engine.ts`, `overlay.tsx`, or `query.ts`.
2. Replay the exact action order against the real Host plane (`dsh-prompt-suggestions/test/host-plane.ts`) or browser plane (`dsh-prompt-suggestions/test/client-plane-support.ts`).
3. If the failure reproduces in real code, treat it as a real bug. Keep the invariant intact and report or fix the product code.
4. If a step in the trace is impossible in the real runtime (for example, a React effect guard or `visible` gate that the model omitted), fix the model to match the real code and rerun TLC.

## Update the model for an intended code change

1. Edit `dsh-prompt-suggestions/formal/PromptSuggestions.tla` so each changed guard, state field, or async boundary matches the updated TypeScript code one-to-one.
2. Run `node dsh-prompt-suggestions/formal/verify.ts` and inspect every pass or counterexample with `/statechart`.
3. Verify the check can still fail by temporarily removing or reordering the new guard in a scratch copy and confirming TLC catches it.
4. Update the coverage list, baseline notes, and sync commit SHA in `PromptSuggestions.tla` and this skill.

## Scope bounds and what is not covered

- Models one session, up to 2 pages, up to 2 turns, and `MaxRequestsPerTurn = 2` (production `MAX_REQUESTS_PER_TURN` is 4).
- Assumes `WaitForMountWatch = TRUE` (each open page's initial mount query reaches Host before Turn 1 starts, matching `gatedSession()` in `test/client-plane-support.ts`, and in multi-page mode each open page checks in during the running turn after `turn/start` rotates `watchers` into `priorWatchers`). If Turn 1 finishes before the mount HTTP POST reaches Host, `engine.observe` skips generation because `this.states.get(session.id)` is still `undefined`.
- Assumes live `enabled = true`, valid prediction input, non-empty non-duplicate model output, and no transport failures exhausting `MAX_TRANSPORT_FAILURES`.
- Does not cover prompt framing (`history.ts`), route/effort selection (`generate.ts`), HTTP envelope validation errors (`route.ts`), DOM positioning (`ghost.ts`), keyboard shortcuts (`input.ts`), or whether the product specification itself matches user intent.
