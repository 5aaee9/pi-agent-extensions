------------------------------ MODULE AskFlow ------------------------------
(*
 * Formal model of the interactive TUI, RPC dialog, timeout, abort, and remote
 * submission state machine in `@indexyz/pi-ask`.
 *
 * Synced to commit: 925fa704c52a5318fe6a539bdebc521b9ee88d1b
 *
 * Covered source files and functions:
 * - pi-ask/src/ask-tool.ts
 *     executeAskTool (required-question timeout override and options.signal forwarding)
 * - pi-ask/src/remote-ask.ts
 *     createRemoteAskRuntime (activeFlows, startFlow, PI_ASK_SUBMIT_EVENT ->
 *     onSubmit -> synchronous activeFlows.delete on ok -> PI_ASK_SUBMIT_RESULT_EVENT,
 *     complete, dispose)
 * - pi-ask/src/ui/dialog-flow.ts
 *     runDialogFlow, settle (synchronous timer clear + remoteFlow.complete + closing.abort),
 *     onExternalAbort, show (signal-only, no duplicate timeout), askQuestions, askQuestion
 * - pi-ask/src/ui/controller.ts
 *     runAskFlow (pre-aborted signal short-circuit + signal forwarding),
 *     createAskFlowController (cleanup, finish, maybeFinish, onAbort, commitState with
 *     finish-gated maybeAutoSubmitState, handleInput, answerTimer, remoteFlow, dispose)
 * - pi-ask/src/ui/auto-submit.ts
 *     maybeAutoSubmitState
 * - pi-ask/src/ui/answer-timer.ts
 *     startAnswerTimer
 * - pi-ask/src/state/transitions.ts
 *     moveTab, toggleCurrentMultiOption, confirmCurrentSelection,
 *     applyNumberShortcut, toggleSkipCurrentQuestion, dismissFlow, expireFlow
 *)

EXTENDS Integers, FiniteSets

CONSTANTS
  Mode,               \* "rpc" (dialog-flow.ts) or "tui" (controller.ts)
  NumQuestions,       \* 1 (single multi question) or 2 (Q1 single, Q2 multi)
  TimeoutConfigured,  \* TRUE when config.behaviour.questionTimeoutSeconds > 0
  AutoSubmit,         \* TRUE when config.behaviour.autoSubmitWhenAnsweredWithoutNotes is true
  ModelRemote,        \* TRUE to model @eko24ive/pi-ask:submit remote submitters
  MaxRemoteSubmits,   \* Upper bound on distinct remote submit requests (0..2)
  ModelDualTimerRace, \* TRUE to model ctx.ui.select's own timeout resolving before dialog-flow's setTimeout
  ModelSignal         \* TRUE to model external tool AbortSignal (`options.signal`) firing

ASSUME
  /\ Mode \in {"rpc", "tui"}
  /\ NumQuestions \in {1, 2}
  /\ TimeoutConfigured \in BOOLEAN
  /\ AutoSubmit \in BOOLEAN
  /\ ModelRemote \in BOOLEAN
  /\ MaxRemoteSubmits \in 0..2
  /\ (ModelRemote => MaxRemoteSubmits >= 1)
  /\ (~ModelRemote => MaxRemoteSubmits = 0)
  /\ ModelDualTimerRace \in BOOLEAN
  /\ ModelSignal \in BOOLEAN

QuestionType(q) ==
  IF NumQuestions = 1 THEN "multi"
  ELSE IF q = 1 THEN "single"
  ELSE "multi"

RemoteOutcome(rid) ==
  IF rid = 1 THEN "remote_1" ELSE "remote_2"

Outcomes == {"none", "submit", "cancel", "timeout", "remote_1", "remote_2"}
SettledValues == {"none", "cancel", "timeout", "remote_1", "remote_2"}
\* `dialog-flow.ts:86-90`: `show()` passes only `{ signal }` (never `timeout`),
\* so `ctx.ui.select` never arms a competing timer in Pi `rpc-mode.js:69-74`.
DialogPassesTimeout == FALSE
RpcDialogStates == {
  "idle",
  "select",
  "input_custom",
  "input_cancel_reason",
  "resolved_answer",
  "resolved_skip",
  "resolved_cancel",
  "resolved_aborted",
  "resolved_dialog_timeout"
}
AnswerStates == {"empty", "answered", "skipped"}

VARIABLES
  \* Form metadata
  hasRequired,       \* BOOLEAN: whether any question has required = true (ask-tool.ts:89)

  \* Shared flow outcome & lifecycle
  flowStatus,        \* "open" | "finished"
  outcomeKind,       \* Outcomes
  resultCancelled,   \* BOOLEAN: AskResult.cancelled
  resultTimedOut,    \* BOOLEAN: AskResult.timedOut === true

  \* Shared timer, interaction, abort, and remote runtime state
  timerArmed,        \* BOOLEAN: unanswered-form timer active (dialog-flow.ts:40 / answer-timer.ts:19)
  userInteracted,    \* BOOLEAN: user already responded at least once (cancels unanswered timeout)
  timeoutElapsed,    \* BOOLEAN: an untouched form's timeout elapsed
  toolSignalAborted, \* BOOLEAN: external tool AbortSignal aborted (ask-tool.ts:87)
  remoteActive,      \* BOOLEAN: flowId present in RemoteAskRuntime.activeFlows (remote-ask.ts:79)
  remoteCount,       \* 0..MaxRemoteSubmits: remote submit requests emitted
  acceptedRemotes,   \* SUBSET (1..MaxRemoteSubmits): remote submits that received { ok: true }

  \* RPC dialog-flow state (dialog-flow.ts)
  rpcQIndex,         \* 1..(NumQuestions + 1)
  rpcDialog,         \* RpcDialogStates
  rpcSettled,        \* SettledValues: `settled` closure variable in runDialogFlow
  rpcClosingAborted, \* BOOLEAN: `closing.signal.aborted`
  rpcMultiPicked,    \* BOOLEAN: at least one option/custom text picked on current multi question

  \* TUI controller state (controller.ts + transitions.ts + auto-submit.ts)
  tuiTab,            \* 1..(NumQuestions + 1); NumQuestions + 1 is the Submit tab
  tuiAnswered,       \* [1..NumQuestions -> AnswerStates]
  tuiCompleted,      \* BOOLEAN: AskState.completed
  tuiCancelled,      \* BOOLEAN: AskState.cancelled
  tuiTimedOut        \* BOOLEAN: AskState.timedOut

vars == <<
  hasRequired,
  flowStatus, outcomeKind, resultCancelled, resultTimedOut,
  timerArmed, userInteracted, timeoutElapsed, toolSignalAborted,
  remoteActive, remoteCount, acceptedRemotes,
  rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked,
  tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
>>

AllQuestionsResolved(answered) ==
  \A q \in 1..NumQuestions : answered[q] \in {"answered", "skipped"}

\* `maybeAutoSubmitState(state, config)` (`auto-submit.ts:5-21`).
\* Assumes no notes were attached (notes disable auto-submit).
TuiMaybeAutoSubmit(tab, answered, completed, cancelled) ==
  IF AutoSubmit /\ ~completed /\ ~cancelled /\ tab = NumQuestions + 1 /\ AllQuestionsResolved(answered)
  THEN TRUE
  ELSE completed

TypeOK ==
  /\ hasRequired \in BOOLEAN
  /\ flowStatus \in {"open", "finished"}
  /\ outcomeKind \in Outcomes
  /\ resultCancelled \in BOOLEAN
  /\ resultTimedOut \in BOOLEAN
  /\ timerArmed \in BOOLEAN
  /\ userInteracted \in BOOLEAN
  /\ timeoutElapsed \in BOOLEAN
  /\ toolSignalAborted \in BOOLEAN
  /\ remoteActive \in BOOLEAN
  /\ remoteCount \in 0..MaxRemoteSubmits
  /\ acceptedRemotes \subseteq (1..MaxRemoteSubmits)
  /\ rpcQIndex \in 1..(NumQuestions + 1)
  /\ rpcDialog \in RpcDialogStates
  /\ rpcSettled \in SettledValues
  /\ rpcClosingAborted \in BOOLEAN
  /\ rpcMultiPicked \in BOOLEAN
  /\ tuiTab \in 1..(NumQuestions + 1)
  /\ tuiAnswered \in [1..NumQuestions -> AnswerStates]
  /\ tuiCompleted \in BOOLEAN
  /\ tuiCancelled \in BOOLEAN
  /\ tuiTimedOut \in BOOLEAN

Init ==
  /\ hasRequired \in (IF TimeoutConfigured THEN BOOLEAN ELSE {FALSE})
  /\ flowStatus = "open"
  /\ outcomeKind = "none"
  /\ resultCancelled = FALSE
  /\ resultTimedOut = FALSE
  \* `ask-tool.ts:89-91`: required questions force timeoutSeconds = 0.
  /\ timerArmed = (TimeoutConfigured /\ ~hasRequired)
  /\ userInteracted = FALSE
  /\ timeoutElapsed = FALSE
  /\ toolSignalAborted = FALSE
  /\ remoteActive = ModelRemote
  /\ remoteCount = 0
  /\ acceptedRemotes = {}
  /\ rpcQIndex = 1
  /\ rpcDialog = IF Mode = "rpc" THEN "select" ELSE "idle"
  /\ rpcSettled = "none"
  /\ rpcClosingAborted = FALSE
  /\ rpcMultiPicked = FALSE
  /\ tuiTab = 1
  /\ tuiAnswered = [q \in 1..NumQuestions |-> "empty"]
  /\ tuiCompleted = FALSE
  /\ tuiCancelled = FALSE
  /\ tuiTimedOut = FALSE

-----------------------------------------------------------------------------
(* External tool AbortSignal (`ask-tool.ts:87`) *)
-----------------------------------------------------------------------------

\* Pi aborts the running tool call's AbortSignal.
\* - In RPC mode (`dialog-flow.ts:53-56`), `onExternalAbort` synchronously calls
\*   `settle(dismissFlow(initialState))` (clearing `timer`, completing `remoteFlow`,
\*   and aborting `closing`) and `signal` also wakes up the open dialog.
\* - In TUI mode (`controller.ts:190-192, 260-264`), `onAbort` synchronously calls
\*   `finish(dismissFlow(state))` (cleaning up listeners/timers, completing `remoteFlow`,
\*   and calling `done(result)`).
ToolSignalAbort ==
  /\ ModelSignal
  /\ flowStatus = "open"
  /\ ~toolSignalAborted
  /\ toolSignalAborted' = TRUE
  /\ IF Mode = "rpc" THEN
       /\ IF rpcSettled = "none" THEN
            /\ rpcSettled' = "cancel"
            /\ rpcClosingAborted' = TRUE
            /\ timerArmed' = FALSE
            /\ remoteActive' = FALSE
          ELSE
            UNCHANGED <<rpcSettled, rpcClosingAborted, timerArmed, remoteActive>>
       /\ UNCHANGED <<
            hasRequired,
            flowStatus, outcomeKind, resultCancelled, resultTimedOut,
            userInteracted, timeoutElapsed,
            remoteCount, acceptedRemotes,
            rpcQIndex, rpcDialog, rpcMultiPicked,
            tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
          >>
     ELSE
       /\ flowStatus' = "finished"
       /\ outcomeKind' = "cancel"
       /\ resultCancelled' = TRUE
       /\ resultTimedOut' = FALSE
       /\ timerArmed' = FALSE
       /\ remoteActive' = FALSE
       /\ tuiCompleted' = TRUE
       /\ tuiCancelled' = TRUE
       /\ tuiTimedOut' = FALSE
       /\ UNCHANGED <<
            hasRequired,
            userInteracted, timeoutElapsed,
            remoteCount, acceptedRemotes,
            rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked,
            tuiTab, tuiAnswered
          >>

-----------------------------------------------------------------------------
(* RPC Dialog Flow Actions (`pi-ask/src/ui/dialog-flow.ts`) *)
-----------------------------------------------------------------------------

\* `dialog-flow.ts:76-79`: `timer = setTimeout(() => settle(expireFlow(initialState)), timeoutMs)`.
\* `settle()` synchronously clears `timer`, completes `remoteFlow` (removing `flowId`
\* from `activeFlows`), and calls `closing.abort()`.
RpcTimerExpire ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ timerArmed
  /\ IF rpcSettled = "none" THEN
       /\ rpcSettled' = "timeout"
       /\ rpcClosingAborted' = TRUE
       /\ timerArmed' = FALSE
       /\ remoteActive' = FALSE
       /\ timeoutElapsed' = TRUE
     ELSE
       /\ timerArmed' = FALSE
       /\ UNCHANGED <<rpcSettled, rpcClosingAborted, remoteActive, timeoutElapsed>>
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       userInteracted, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* `dialog-flow.ts:86-90` + Pi `rpc-mode.js:69-74`:
\* Would fire only if `show()` passed `timeout: timeoutMs` to `ctx.ui.select`
\* alongside its own `setTimeout`. Because `DialogPassesTimeout = FALSE`, Pi never
\* arms a competing dialog timer.
RpcDialogTimeoutBeatTimer ==
  /\ ModelDualTimerRace
  /\ DialogPassesTimeout
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ timerArmed
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ rpcDialog' = "resolved_dialog_timeout"
  /\ timerArmed' = FALSE
  /\ timeoutElapsed' = TRUE
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       userInteracted, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* `dialog-flow.ts:60-74` + `remote-ask.ts:95-108`:
\* Remote caller emits `@eko24ive/pi-ask:submit` with a valid answer. If `flowId`
\* is still in `activeFlows` and `settled` is not set, `settle(state)` synchronously
\* clears `timer`, calls `remoteFlow.complete()` (removing `flowId` from `activeFlows`),
\* and calls `closing.abort()`, returning `{ ok: true }`. Otherwise `remote-ask.ts`
\* (or `onSubmit`) rejects with `{ ok: false, error: "flow_not_found" }`.
RpcRemoteSubmit ==
  /\ ModelRemote
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ remoteCount < MaxRemoteSubmits
  /\ LET rid == remoteCount + 1
     IN
       /\ remoteCount' = rid
       /\ IF remoteActive /\ rpcSettled = "none" THEN
            /\ acceptedRemotes' = acceptedRemotes \union {rid}
            /\ rpcSettled' = RemoteOutcome(rid)
            /\ rpcClosingAborted' = TRUE
            /\ timerArmed' = FALSE
            /\ remoteActive' = FALSE
          ELSE
            UNCHANGED <<acceptedRemotes, rpcSettled, rpcClosingAborted, timerArmed, remoteActive>>
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       userInteracted, timeoutElapsed, toolSignalAborted,
       rpcQIndex, rpcDialog, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* `rpc-mode.js:53, 64-67` + `dialog-flow.ts:48-55, 156-167`:
\* When `signal` (`options.signal` or `closing.signal`) aborts, an open dialog
\* resolves `undefined` and `show()` clears `timer`.
\* In `input_custom` / `input_cancel_reason`, `askQuestion` treats `undefined`
\* as `continue` (lines 157-159, 165-167), looping back to `dialogs.select`,
\* which immediately resolves `undefined` on the next step because `signal.aborted`.
RpcDialogAbortWakeup ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog \in {"select", "input_custom", "input_cancel_reason"}
  /\ (rpcClosingAborted \/ toolSignalAborted)
  /\ timerArmed' = FALSE
  /\ rpcDialog' = IF rpcDialog = "select" THEN "resolved_aborted" ELSE "select"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       userInteracted, timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User selects a single-choice option (line 143-145) or Done on multi (line 173-174).
RpcUserPickSingleOrDone ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ (QuestionType(rpcQIndex) = "single" \/ rpcMultiPicked)
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ rpcDialog' = "resolved_answer"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User toggles an option on a multi-select question (line 146-150).
RpcUserToggleMulti ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ QuestionType(rpcQIndex) = "multi"
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ rpcMultiPicked' = ~rpcMultiPicked
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User picks "Skip this question" (line 152-154).
RpcUserSkip ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ rpcDialog' = "resolved_skip"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User closes the select dialog without choosing (line 139-141).
RpcUserCloseDialog ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ rpcDialog' = "resolved_cancel"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User chooses "Type your own answer" (line 164).
RpcUserOpenCustomInput ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ rpcDialog' = "input_custom"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User submits non-empty custom text (lines 168-174).
RpcUserSubmitCustomInput ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "input_custom"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ IF QuestionType(rpcQIndex) = "multi"
     THEN /\ rpcMultiPicked' = TRUE
          /\ rpcDialog' = "select"
     ELSE /\ rpcMultiPicked' = rpcMultiPicked
          /\ rpcDialog' = "resolved_answer"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timerArmed, userInteracted, timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User cancels the custom text input dialog (lines 165-167 -> returns to select).
RpcUserCancelCustomInput ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "input_custom"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ rpcDialog' = "select"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timerArmed, userInteracted, timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User chooses "Cancel and tell the agent why" (line 155-156).
RpcUserOpenCancelReason ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "select"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ rpcDialog' = "input_cancel_reason"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User submits a cancel reason (line 160).
RpcUserSubmitCancelReason ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "input_cancel_reason"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ rpcDialog' = "resolved_cancel"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timerArmed, userInteracted, timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* User dismisses the cancel-reason input dialog (lines 157-159 -> returns to select).
RpcUserDismissCancelReason ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog = "input_cancel_reason"
  /\ ~rpcClosingAborted
  /\ ~toolSignalAborted
  /\ rpcDialog' = "select"
  /\ UNCHANGED <<
       hasRequired,
       flowStatus, outcomeKind, resultCancelled, resultTimedOut,
       timerArmed, userInteracted, timeoutElapsed, toolSignalAborted,
       remoteActive, remoteCount, acceptedRemotes,
       rpcQIndex, rpcSettled, rpcClosingAborted, rpcMultiPicked,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

\* `dialog-flow.ts:79-86, 98-111`: `askQuestions` resumes after `await askQuestion(...)`.
RpcAskQuestionsStep ==
  /\ Mode = "rpc"
  /\ flowStatus = "open"
  /\ rpcDialog \in {
       "resolved_answer",
       "resolved_skip",
       "resolved_cancel",
       "resolved_aborted",
       "resolved_dialog_timeout"
     }
  /\ IF rpcSettled # "none" THEN
       \* Lines 112-114: `settled()` returns the settled result (timeout, cancel/abort, or remote).
       /\ flowStatus' = "finished"
       /\ outcomeKind' = rpcSettled
       /\ resultCancelled' = (rpcSettled \in {"timeout", "cancel"})
       /\ resultTimedOut' = (rpcSettled = "timeout")
       /\ timerArmed' = FALSE
       /\ remoteActive' = FALSE
       /\ rpcDialog' = "idle"
       /\ UNCHANGED <<rpcQIndex, rpcMultiPicked>>
     ELSE IF rpcDialog \in {"resolved_cancel", "resolved_aborted", "resolved_dialog_timeout"} THEN
       \* Lines 102-104: `return dismissFlow(state, outcome.reason)`.
       /\ flowStatus' = "finished"
       /\ outcomeKind' = "cancel"
       /\ resultCancelled' = TRUE
       /\ resultTimedOut' = FALSE
       /\ timerArmed' = FALSE
       /\ remoteActive' = FALSE
       /\ rpcDialog' = "idle"
       /\ UNCHANGED <<rpcQIndex, rpcMultiPicked>>
     ELSE IF rpcQIndex < NumQuestions THEN
       \* Advance to next question in loop (lines 95-97).
       /\ rpcQIndex' = rpcQIndex + 1
       /\ rpcDialog' = "select"
       /\ rpcMultiPicked' = FALSE
       /\ UNCHANGED <<flowStatus, outcomeKind, resultCancelled, resultTimedOut, timerArmed, remoteActive>>
     ELSE
       \* All questions answered/skipped (lines 107-111, 80-85).
       /\ flowStatus' = "finished"
       /\ outcomeKind' = "submit"
       /\ resultCancelled' = FALSE
       /\ resultTimedOut' = FALSE
       /\ timerArmed' = FALSE
       /\ remoteActive' = FALSE
       /\ rpcDialog' = "idle"
       /\ UNCHANGED <<rpcQIndex, rpcMultiPicked>>
  /\ UNCHANGED <<
       hasRequired,
       userInteracted, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcSettled, rpcClosingAborted,
       tuiTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut
     >>

-----------------------------------------------------------------------------
(* TUI Controller Actions (`pi-ask/src/ui/controller.ts`) *)
-----------------------------------------------------------------------------

\* Helper representing `commitState(nextState, { finish })` (`controller.ts:199-219`).
\* `maybeAutoSubmitState` runs only when `finish = TRUE`, and any completed state
\* finishes synchronously via `maybeFinish()`.
TuiCommit(nextTab, nextAnswered, nextCompleted, nextCancelled, nextTimedOut, nextOutcome, finish) ==
  LET finalCompleted ==
        IF finish
        THEN TuiMaybeAutoSubmit(nextTab, nextAnswered, nextCompleted, nextCancelled)
        ELSE nextCompleted
      willFinish == (finish \/ finalCompleted) /\ finalCompleted
  IN
    /\ tuiTab' = nextTab
    /\ tuiAnswered' = nextAnswered
    /\ tuiCompleted' = finalCompleted
    /\ tuiCancelled' = nextCancelled
    /\ tuiTimedOut' = nextTimedOut
    /\ IF willFinish THEN
         /\ flowStatus' = "finished"
         /\ outcomeKind' = nextOutcome
         /\ resultCancelled' = nextCancelled
         /\ resultTimedOut' = nextTimedOut
         /\ timerArmed' = FALSE
         /\ remoteActive' = FALSE
       ELSE
         /\ UNCHANGED <<flowStatus, outcomeKind, resultCancelled, resultTimedOut, remoteActive>>

\* `controller.ts:252-256`: `answerTimer` expires -> `commitState(expireFlow(state), { finish: true })`.
TuiTimerExpire ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ timerArmed
  /\ timerArmed' = FALSE
  /\ timeoutElapsed' = TRUE
  /\ TuiCommit(tuiTab, tuiAnswered, TRUE, TRUE, TRUE, "timeout", TRUE)
  /\ UNCHANGED <<
       hasRequired, userInteracted, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:268-283`: remote submit calls `commitState(resolution.state, { finish: true })`
\* synchronously, which calls `maybeFinish()` -> `remoteFlow.complete(result)` (`remoteActive' = FALSE`).
TuiRemoteSubmit ==
  /\ ModelRemote
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ remoteActive
  /\ remoteCount < MaxRemoteSubmits
  /\ LET rid == remoteCount + 1
     IN
       /\ remoteCount' = rid
       /\ acceptedRemotes' = acceptedRemotes \union {rid}
       /\ TuiCommit(NumQuestions + 1, tuiAnswered, TRUE, FALSE, FALSE, RemoteOutcome(rid), TRUE)
  /\ UNCHANGED <<
       hasRequired, userInteracted, timeoutElapsed, toolSignalAborted,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:325, 433-438`: Space toggles a multi option -> `commitState(..., {})` (`finish = FALSE`).
TuiUserToggleMulti ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ tuiTab <= NumQuestions
  /\ QuestionType(tuiTab) = "multi"
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ LET nextStatus == IF tuiAnswered[tuiTab] = "answered" THEN "empty" ELSE "answered"
         nextAns == [tuiAnswered EXCEPT ![tuiTab] = nextStatus]
     IN TuiCommit(tuiTab, nextAns, tuiCompleted, tuiCancelled, tuiTimedOut, "submit", FALSE)
  /\ UNCHANGED <<
       hasRequired, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:325, 425-428`: Tab / Shift+Tab moves active tab -> `commitState(moveTab(...))` (`finish = FALSE`).
TuiUserMoveTab ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ \E delta \in {-1, 1} :
       LET total == NumQuestions + 1
           nextTab == (((tuiTab - 1) + delta + total) % total) + 1
       IN TuiCommit(nextTab, tuiAnswered, tuiCompleted, tuiCancelled, tuiTimedOut, "submit", FALSE)
  /\ UNCHANGED <<
       hasRequired, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:325, 414-417`: `s` skips/unskips current question -> `commitState(..., { finish: true })`.
TuiUserSkip ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ tuiTab <= NumQuestions
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ IF tuiAnswered[tuiTab] = "skipped" THEN
       LET nextAns == [tuiAnswered EXCEPT ![tuiTab] = "empty"]
       IN TuiCommit(tuiTab, nextAns, tuiCompleted, tuiCancelled, tuiTimedOut, "submit", TRUE)
     ELSE
       LET nextAns == [tuiAnswered EXCEPT ![tuiTab] = "skipped"]
           nextTab == IF tuiTab < NumQuestions + 1 THEN tuiTab + 1 ELSE tuiTab
       IN TuiCommit(nextTab, nextAns, tuiCompleted, tuiCancelled, tuiTimedOut, "submit", TRUE)
  /\ UNCHANGED <<
       hasRequired, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:325, 418-424`: Digit shortcut on a multi question toggles option with `{ finish: true }`.
TuiUserNumberShortcutMulti ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ tuiTab <= NumQuestions
  /\ QuestionType(tuiTab) = "multi"
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ LET nextStatus == IF tuiAnswered[tuiTab] = "answered" THEN "empty" ELSE "answered"
         nextAns == [tuiAnswered EXCEPT ![tuiTab] = nextStatus]
     IN TuiCommit(tuiTab, nextAns, tuiCompleted, tuiCancelled, tuiTimedOut, "submit", TRUE)
  /\ UNCHANGED <<
       hasRequired, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:325, 439-442`: Enter confirms current option / advances tab / submits on Submit tab (`finish = TRUE`).
TuiUserConfirm ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ IF tuiTab <= NumQuestions THEN
       LET nextAns ==
             IF QuestionType(tuiTab) = "single"
             THEN [tuiAnswered EXCEPT ![tuiTab] = "answered"]
             ELSE tuiAnswered
           nextTab == tuiTab + 1
       IN TuiCommit(nextTab, nextAns, tuiCompleted, tuiCancelled, tuiTimedOut, "submit", TRUE)
     ELSE
       TuiCommit(tuiTab, tuiAnswered, TRUE, FALSE, FALSE, "submit", TRUE)
  /\ UNCHANGED <<
       hasRequired, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

\* `controller.ts:325, 443-450`: Cancel / dismiss finishes with `dismissFlow(state)` (`finish = TRUE`).
TuiUserCancel ==
  /\ Mode = "tui"
  /\ flowStatus = "open"
  /\ timerArmed' = FALSE
  /\ userInteracted' = TRUE
  /\ TuiCommit(tuiTab, tuiAnswered, TRUE, TRUE, FALSE, "cancel", TRUE)
  /\ UNCHANGED <<
       hasRequired, timeoutElapsed, toolSignalAborted,
       remoteCount, acceptedRemotes,
       rpcQIndex, rpcDialog, rpcSettled, rpcClosingAborted, rpcMultiPicked
     >>

-----------------------------------------------------------------------------
(* Terminal stuttering step *)
-----------------------------------------------------------------------------

Done ==
  /\ flowStatus = "finished"
  /\ UNCHANGED vars

InternalStep ==
  \/ RpcDialogAbortWakeup
  \/ RpcAskQuestionsStep

Next ==
  \/ ToolSignalAbort
  \/ RpcTimerExpire
  \/ RpcDialogTimeoutBeatTimer
  \/ RpcRemoteSubmit
  \/ RpcDialogAbortWakeup
  \/ RpcUserPickSingleOrDone
  \/ RpcUserToggleMulti
  \/ RpcUserSkip
  \/ RpcUserCloseDialog
  \/ RpcUserOpenCustomInput
  \/ RpcUserSubmitCustomInput
  \/ RpcUserCancelCustomInput
  \/ RpcUserOpenCancelReason
  \/ RpcUserSubmitCancelReason
  \/ RpcUserDismissCancelReason
  \/ RpcAskQuestionsStep
  \/ TuiTimerExpire
  \/ TuiRemoteSubmit
  \/ TuiUserToggleMulti
  \/ TuiUserMoveTab
  \/ TuiUserSkip
  \/ TuiUserNumberShortcutMulti
  \/ TuiUserConfirm
  \/ TuiUserCancel
  \/ Done

Spec ==
  /\ Init
  /\ [][Next]_vars
  /\ WF_vars(InternalStep)

-----------------------------------------------------------------------------
(* Safety Invariants & Liveness Properties *)
-----------------------------------------------------------------------------

\* 1. Required questions never time out (`ask-tool.ts:88-91`).
RequiredNeverTimesOut ==
  hasRequired => (~timerArmed /\ ~resultTimedOut)

\* 2. Once the user interacts, the unanswered-form timer stops and the flow never times out
\*    (`dialog-flow.ts:47, 52-53`, `controller.ts:325`, `answer-timer.ts:12`).
NoTimeoutAfterFirstResponse ==
  userInteracted => (~timerArmed /\ ~resultTimedOut)

\* 3. In TUI mode, marking `state.completed = true` (including via auto-submit) must
\*    finish the flow instead of leaving it open in a poisoned completed state
\*    (`controller.ts:167-186`, `auto-submit.ts:5-21`).
CompletedStateMustFinishFlow ==
  (Mode = "tui" /\ tuiCompleted) => (flowStatus = "finished")

\* 4. At most one remote `@eko24ive/pi-ask:submit` request may receive `{ ok: true }`
\*    on `@eko24ive/pi-ask:submit-result` for a single flow (`remote-ask.ts:95-105`).
AtMostOneAcceptedRemoteSubmit ==
  Cardinality(acceptedRemotes) <= 1

\* 5. Whenever a remote submission receives `{ ok: true }`, the finished flow outcome
\*    must be that accepted submission — never silently discarded in favour of timeout
\*    or another submitter (`remote-ask.ts:95-105`, `dialog-flow.ts:34-37, 68-74`).
AcceptedRemoteSubmitDeterminesOutcome ==
  (flowStatus = "finished" /\ acceptedRemotes # {}) =>
    \A rid \in acceptedRemotes : outcomeKind = RemoteOutcome(rid)

\* 6. When an untouched flow expires because its timeout elapsed (with no user
\*    interaction, no remote submit, and no tool abort), the finished result must
\*    report `timedOut = TRUE` rather than a plain user cancellation
\*    (`dialog-flow.ts:39-55`, `result.ts:16-17`).
UntouchedTimeoutReportsTimedOut ==
  (flowStatus = "finished" /\ timeoutElapsed /\ ~userInteracted /\ acceptedRemotes = {} /\ ~toolSignalAborted) =>
    resultTimedOut

\* 7. Once a flow finishes, its `flowId` is removed from `activeFlows` (`remote-ask.ts:145, 157`).
NoActiveRemoteFlowAfterFinish ==
  (flowStatus = "finished") => ~remoteActive

\* 8. Aborting the tool's `AbortSignal` must terminate an active ask flow without
\*    waiting for user input (`ask-tool.ts:87`, `controller.ts:88, 100-114`).
ToolAbortEventuallyFinishes ==
  (toolSignalAborted /\ flowStatus = "open") ~> (flowStatus = "finished")

=============================================================================
