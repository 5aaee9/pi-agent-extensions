---
name: verify-pi-ask
description: Formally model-check the TUI controller, RPC dialog loop, timeout, tool abort, auto-submit, and remote submission state machine in pi-ask using TLA+ and TLC. Use when editing pi-ask/src/ask-tool.ts, pi-ask/src/remote-ask.ts, pi-ask/src/ui/dialog-flow.ts, pi-ask/src/ui/controller.ts, pi-ask/src/ui/auto-submit.ts, pi-ask/src/ui/answer-timer.ts, or pi-ask/src/state/transitions.ts, or when reviewing changes to ask flow settlement, timeouts, auto-submit, or abort handling.
---

# Verify `pi-ask` interactive TUI, RPC dialog, timeout, and remote submission state machine

Run TLC against the TLA+ specification in `pi-ask/formal/AskFlow.tla` whenever a change touches `pi-ask`'s flow settlement, timeout timers, auto-submit, tool `AbortSignal`, or `@eko24ive/pi-ask:submit` remote handling.

## Coverage and sync commit

- **Sync commit SHA**: `925fa704c52a5318fe6a539bdebc521b9ee88d1b`
- **Covered files and functions**:
  - `pi-ask/src/ask-tool.ts`: `executeAskTool` (required-question timeout override and `signal` forwarding)
  - `pi-ask/src/remote-ask.ts`: `createRemoteAskRuntime` (`activeFlows`, `startFlow`, `PI_ASK_SUBMIT_EVENT` -> `onSubmit` -> synchronous `activeFlows.delete` on `ok` -> `PI_ASK_SUBMIT_RESULT_EVENT`, `complete`, `dispose`)
  - `pi-ask/src/ui/dialog-flow.ts`: `runDialogFlow`, `settle` (synchronous `clearTimer`, `remoteFlow.complete`, and `closing.abort`), `onExternalAbort`, `show` (signal-only, no duplicate dialog timeout), `askQuestions`, `askQuestion`
  - `pi-ask/src/ui/controller.ts`: `runAskFlow` (pre-aborted signal short-circuit and `signal` forwarding), `createAskFlowController` (`cleanup`, `finish`, `maybeFinish`, `onAbort`, `commitState` with finish-gated `maybeAutoSubmitState`, `handleInput`, `answerTimer`, `remoteFlow`, `dispose`)
  - `pi-ask/src/ui/auto-submit.ts`: `maybeAutoSubmitState` (submit-view guard)
  - `pi-ask/src/ui/answer-timer.ts`: `startAnswerTimer`
  - `pi-ask/src/state/transitions.ts`: `moveTab`, `toggleCurrentMultiOption`, `confirmCurrentSelection`, `applyNumberShortcut`, `toggleSkipCurrentQuestion`, `dismissFlow`, `expireFlow`

Check whether covered files drifted after the sync commit before you trust a pass:

```bash
git log --oneline 925fa704c52a5318fe6a539bdebc521b9ee88d1b..HEAD -- \
  pi-ask/src/ask-tool.ts \
  pi-ask/src/remote-ask.ts \
  pi-ask/src/ui/dialog-flow.ts \
  pi-ask/src/ui/controller.ts \
  pi-ask/src/ui/auto-submit.ts \
  pi-ask/src/ui/answer-timer.ts \
  pi-ask/src/state/transitions.ts
```

Move the sync commit SHA forward in both this file and `pi-ask/formal/AskFlow.tla` only after you confirm that every action, guard, and variable in the model matches the code at the new commit.

## Properties checked

1. `RequiredNeverTimesOut`: When any question is marked `required: true`, the unanswered-form timeout is disabled and the flow never expires with `timedOut: true`. Breaking this drops answers the agent cannot proceed without.
2. `NoTimeoutAfterFirstResponse`: Once the user responds to the first RPC dialog or presses any key in the TUI, the unanswered-form timer stops and never expires the flow later. Breaking this discards an active user's in-progress answers.
3. `CompletedStateMustFinishFlow`: Whenever `state.completed` becomes `true` in TUI mode (including via `autoSubmitWhenAnsweredWithoutNotes`), the controller finishes the flow instead of leaving the dialog open in a poisoned `completed: true` state. Breaking this stalls auto-submit and causes subsequent edits on earlier tabs to submit prematurely.
4. `AtMostOneAcceptedRemoteSubmit`: At most one `@eko24ive/pi-ask:submit` request receives `{ ok: true }` on `@eko24ive/pi-ask:submit-result` for a given flow. Breaking this tells multiple remote callers their submission succeeded.
5. `AcceptedRemoteSubmitDeterminesOutcome`: Whenever a remote submission receives `{ ok: true }`, the finished flow outcome is that accepted submission rather than `timedOut` or another submitter's answer. Breaking this silently drops answers that the event bus acknowledged as accepted.
6. `UntouchedTimeoutReportsTimedOut`: When an untouched form expires because its timeout elapsed (with no user interaction, remote submit, or tool abort), the result sets `timedOut: true` instead of reporting a user cancellation. Breaking this tells the agent the user explicitly cancelled when they were merely away.
7. `NoActiveRemoteFlowAfterFinish`: Once a flow finishes, its `flowId` is removed from `activeFlows`. Breaking this leaks active flow handles and accepts stale remote submissions.
8. `ToolAbortEventuallyFinishes`: Aborting the tool's `AbortSignal` terminates an active ask flow without waiting for user input. Breaking this hangs aborted tool calls until manual interaction.

## How to run

Requires `java` on `PATH` and Node `>=22.19.0`. The runner downloads pinned `tla2tools.jar` `v1.8.0` (verified by SHA-256) into the user cache outside this checkout, or uses `TLA2TOOLS_JAR` for offline runs.

Run all configurations:

```bash
node pi-ask/formal/verify.ts
```

Run one configuration:

```bash
node pi-ask/formal/verify.ts --config rpc-base
node pi-ask/formal/verify.ts --config tui-base
node pi-ask/formal/verify.ts --config rpc-remote
node pi-ask/formal/verify.ts --config rpc-timeout
node pi-ask/formal/verify.ts --config tui-autosubmit
node pi-ask/formal/verify.ts --config tui-signal
```

Read every TLC result with the pstack `/statechart` skill so counterexamples appear as shortest paths in plain words and passing models appear as state charts without requiring the reader to learn TLA+.

## Baseline

- `--config rpc-base` (`Mode = "rpc"`, `NumQuestions = 2`, `TimeoutConfigured = TRUE`, `ModelRemote = FALSE`, `ModelDualTimerRace = FALSE`, `ModelSignal = TRUE`): **PASS** (212 states generated, 104 distinct states, depth 7). All safety invariants, deadlock check, and `ToolAbortEventuallyFinishes` hold.
- `--config tui-base` (`Mode = "tui"`, `NumQuestions = 2`, `TimeoutConfigured = TRUE`, `AutoSubmit = FALSE`, `ModelRemote = TRUE`, `MaxRemoteSubmits = 2`, `ModelSignal = FALSE`): **PASS** (450 states generated, 149 distinct states, depth 5). All safety invariants and deadlock check hold.
- `--config rpc-remote` (`Mode = "rpc"`, `NumQuestions = 1`, `TimeoutConfigured = TRUE`, `ModelRemote = TRUE`, `MaxRemoteSubmits = 2`): **PASS** (208 states generated, 113 distinct states, depth 6). `settle()` clears `timer` and calls `remoteFlow.complete()` synchronously (and `remote-ask.ts` deletes `flowId` on `ok`), so concurrent or post-timeout remote submissions are rejected with `flow_not_found`.
- `--config rpc-timeout` (`Mode = "rpc"`, `NumQuestions = 1`, `TimeoutConfigured = TRUE`, `ModelDualTimerRace = TRUE`): **PASS** (72 states generated, 35 distinct states, depth 4). `show()` passes only `{ signal }` (no duplicate dialog `timeout`), so untouched expiry always runs `settle(expireFlow)` and reports `timedOut: true`.
- `--config tui-autosubmit` (`Mode = "tui"`, `NumQuestions = 1`, `AutoSubmit = TRUE`): **PASS** (37 states generated, 12 distinct states, depth 4). `commitState` runs `maybeAutoSubmitState` only when `options.finish` is `true` and finishes whenever `state.completed` becomes `true`, eliminating the zombie completed state.
- `--config tui-signal` (`Mode = "tui"`, `NumQuestions = 1`, `ModelSignal = TRUE`): **PASS** (64 states generated, 23 distinct states, depth 4). `runAskFlow` short-circuits on a pre-aborted signal and `createAskFlowController` listens to `options.signal` to finish cleanly and remove its listener.

All seven safety invariants, deadlock checks, and `ToolAbortEventuallyFinishes` hold across all six configurations. Do not weaken any invariant or property if a future change introduces a failure.

## Distinguish a real bug from a modeling error

When TLC reports a counterexample:

1. Map every action in the shortest trace back to the exact line in `ask-tool.ts`, `remote-ask.ts`, `dialog-flow.ts`, `controller.ts`, `auto-submit.ts`, `answer-timer.ts`, or `transitions.ts`.
2. Replay the exact action sequence against the real `pi-ask` code (RPC via `pi-ask/test/host-plane.ts` or `runDialogFlow`, TUI via `pi-ask/test/tui-plane.ts` or `runAskFlow`).
3. If the failure reproduces in real code, treat it as a real bug. Keep the invariant intact and report or fix the product code.
4. If a step in the trace is impossible in the real runtime (for example, a guard or synchronous cleanup that the model omitted), fix the model to match the real code and rerun TLC.

## Update the model for an intended code change

1. Edit `pi-ask/formal/AskFlow.tla` so each changed guard, state field, or async boundary matches the updated TypeScript code one-to-one.
2. Run `node pi-ask/formal/verify.ts` and inspect every pass or counterexample with `/statechart`.
3. Verify the check can still fail by temporarily removing or reordering the new guard in a scratch copy and confirming TLC catches it.
4. Update the coverage list, baseline notes, and sync commit SHA in `AskFlow.tla` and this skill.

## Scope bounds and what is not covered

- Models one ask flow with 1 or 2 questions (`single` and `multi`), up to 2 remote submit requests (`MaxRemoteSubmits = 2`), and assumes valid normalized question payloads and valid remote answer payloads (no `invalid_input` or `invalid_answer` rejections).
- Assumes no question/option notes are attached when testing `AutoSubmit = TRUE` (notes suppress auto-submit in `auto-submit.ts:16`).
- Does not model nested `/ask-settings` overlay composition (`controller.ts:207-216`), live config hot-reload (`controller.ts:258-264`), `confirmDismissWhenDirty` two-step dismissal (`controller.ts:194-205`), `pending-ask.ts` session-start resume, `answer-extraction.ts` LLM extraction, terminal rendering/keymaps, or whether the product specification itself matches user intent.
