-------------------------- MODULE PromptSuggestions --------------------------
(*
 * Formal model of the asynchronous client/host suggestion query and cancellation
 * protocol in `@indexyz/dsh-prompt-suggestions`.
 *
 * Synced to commit: c8924f5ca44ec45ea1398f6108bb1385148a4fa5 (origin/main)
 *
 * Covered source files and functions:
 * - dsh-prompt-suggestions/src/host/engine.ts
 *     SuggestionEngine.observe, SuggestionEngine.request,
 *     SuggestionEngine.startGeneration, SuggestionEngine.runGeneration,
 *     SuggestionEngine.finish, SuggestionEngine.cancel, SuggestionEngine.reset,
 *     SuggestionEngine.notify, SuggestionEngine.waitForChange, replyOf
 * - dsh-prompt-suggestions/src/client/overlay.tsx
 *     SuggestionOverlay (lifetimeRef effect, query effect with `latest` flag,
 *     `hide()`, `next()` for Down Arrow)
 * - dsh-prompt-suggestions/src/client/query.ts
 *     awaitSuggestion (ENDPOINT_WAIT_MS `pending` retry loop with RETRY_MS sleep)
 *)

EXTENDS Integers, FiniteSets

CONSTANTS
  Pages,              \* Set of browser pages viewing the same session (e.g. {"p1"} or {"p1", "p2"})
  MaxTurns,           \* Maximum completed turns to explore (e.g. 1 or 2)
  MaxRequestsPerTurn, \* Bounded model of MAX_REQUESTS_PER_TURN (4 in constants.ts)
  MaxGen,             \* Upper bound on distinct generation controller IDs
  WaitForMountWatch,  \* TRUE: first turn waits until an initial mount query reaches Host (matches gatedSession)
                      \* FALSE: first turn may start/end before the mount query arrives on the wire
  ModelAnother        \* TRUE: model Down Arrow (`next()`, another=true) and Escape dismissal (`hide()`)

ASSUME
  /\ Pages # {}
  /\ MaxTurns >= 1
  /\ MaxRequestsPerTurn >= 1
  /\ MaxGen >= MaxTurns * MaxRequestsPerTurn
  /\ WaitForMountWatch \in BOOLEAN
  /\ ModelAnother \in BOOLEAN

\* Query effect slots per page (`overlay.tsx:111-124`):
\*   0           -> initial mount query (blank=TRUE, running=FALSE)
\*   <<t, "run">>  -> query sent when page observes turn t starting (running=TRUE)
\*   <<t, "post">> -> query sent when page observes turn t ending (running=FALSE)
MountSlot == <<0, "mount">>
Slots == {MountSlot} \union ((1..MaxTurns) \X {"run", "post"})

QueryPhases == {"idle", "sent", "waiting", "sleeping", "reply_none", "reply_ready", "done"}

VARIABLES
  \* Host session timeline
  hostTurn,        \* 0..MaxTurns: latest turn emitted by the session
  hostRunning,     \* BOOLEAN: TRUE between turn/start and turn/end

  \* Host SuggestionEngine per-session state (`engine.ts:29-39`)
  hasState,        \* BOOLEAN: this.states.has(session.id)
  watched,         \* BOOLEAN: state.watched
  completedTurn,   \* 0..MaxTurns: state.completedTurn (0 = undefined)
  textsCount,      \* 0..MaxRequestsPerTurn: state.texts.length
  textsTurn,       \* 0..MaxTurns: turn that produced state.texts (0 when empty)
  requests,        \* 0..MaxRequestsPerTurn: state.requests
  nextGenId,       \* 1..(MaxGen + 1): monotonic AbortController identity allocator
  activeGen,       \* 0..MaxGen: state.controller (0 = undefined)
  inFlightGens,    \* SUBSET (1..MaxGen): async runGeneration promises still in flight
  genTurn,         \* [1..MaxGen -> 0..MaxTurns]: turn each generation belongs to

  \* Per-page SuggestionOverlay state (`overlay.tsx:45-147`)
  pageOpen,        \* [Pages -> BOOLEAN]: overlay mounted on this session (`lifetimeRef` not aborted)
  pageTurn,        \* [Pages -> 0..MaxTurns]: latest turn observed via useSession
  pageRunning,     \* [Pages -> BOOLEAN]: useSession(s => s.running)
  pageShownTurn,   \* [Pages -> 0..MaxTurns]: turn whose suggestion is in `shown` (0 = NOTHING)
  pageLatestSlot,  \* [Pages -> Slots]: query effect run whose closure still has `latest === true`
  pageDismissed,   \* [Pages -> BOOLEAN]: user explicitly dismissed via Escape (`hide()`)
  pageHadParked,   \* [Pages -> BOOLEAN]: page had a waiter parked when it left (for orphan-gen check)

  \* Per-page, per-slot query RPC state (`query.ts:83-104` + `engine.ts:159-192`)
  qPhase,          \* [Pages -> [Slots -> QueryPhases]]
  qReplyTurn,      \* [Pages -> [Slots -> 0..MaxTurns]]

  \* Per-page Down Arrow (`another = true`) query state (`overlay.tsx:130-147`)
  anotherPhase,    \* [Pages -> QueryPhases]
  anotherReplyTurn \* [Pages -> 0..MaxTurns]

hostVars == <<hostTurn, hostRunning, hasState, watched, completedTurn, textsCount,
              textsTurn, requests, nextGenId, activeGen, inFlightGens, genTurn>>
pageVars == <<pageOpen, pageTurn, pageRunning, pageShownTurn, pageLatestSlot,
              pageDismissed, pageHadParked>>
queryVars == <<qPhase, qReplyTurn, anotherPhase, anotherReplyTurn>>
vars == <<hostVars, pageVars, queryVars>>

TypeOK ==
  /\ hostTurn \in 0..MaxTurns
  /\ hostRunning \in BOOLEAN
  /\ hasState \in BOOLEAN
  /\ watched \in BOOLEAN
  /\ completedTurn \in 0..MaxTurns
  /\ textsCount \in 0..MaxRequestsPerTurn
  /\ textsTurn \in 0..MaxTurns
  /\ requests \in 0..MaxRequestsPerTurn
  /\ nextGenId \in 1..(MaxGen + 1)
  /\ activeGen \in 0..MaxGen
  /\ inFlightGens \subseteq 1..MaxGen
  /\ genTurn \in [1..MaxGen -> 0..MaxTurns]
  /\ pageOpen \in [Pages -> BOOLEAN]
  /\ pageTurn \in [Pages -> 0..MaxTurns]
  /\ pageRunning \in [Pages -> BOOLEAN]
  /\ pageShownTurn \in [Pages -> 0..MaxTurns]
  /\ pageLatestSlot \in [Pages -> Slots]
  /\ pageDismissed \in [Pages -> BOOLEAN]
  /\ pageHadParked \in [Pages -> BOOLEAN]
  /\ qPhase \in [Pages -> [Slots -> QueryPhases]]
  /\ qReplyTurn \in [Pages -> [Slots -> 0..MaxTurns]]
  /\ anotherPhase \in [Pages -> QueryPhases]
  /\ anotherReplyTurn \in [Pages -> 0..MaxTurns]

\* Helper: whether any waiter on any page other than `excludedPage` is currently in `state.waiters`.
OtherNormalWaiterExists(excludedPage) ==
  \E p2 \in Pages \ {excludedPage}, s \in Slots : qPhase[p2][s] = "waiting"

OtherAnotherWaiterExists(excludedPage) ==
  \E p2 \in Pages \ {excludedPage} : anotherPhase[p2] = "waiting"

AnyOtherWaiterExists(excludedPage) ==
  OtherNormalWaiterExists(excludedPage) \/ OtherAnotherWaiterExists(excludedPage)

\* Helper: `engine.ts:276-280` notify(state) wakes every currently parked waiter with `replyOf(state)`.
NotifyAllWithNone ==
  /\ qPhase' = [p \in Pages |->
       [s \in Slots |->
         IF qPhase[p][s] = "waiting" THEN "reply_none" ELSE qPhase[p][s]]]
  /\ qReplyTurn' = [p \in Pages |->
       [s \in Slots |->
         IF qPhase[p][s] = "waiting" THEN 0 ELSE qReplyTurn[p][s]]]
  /\ anotherPhase' = [p \in Pages |->
       IF anotherPhase[p] = "waiting" THEN "reply_none" ELSE anotherPhase[p]]
  /\ anotherReplyTurn' = [p \in Pages |->
       IF anotherPhase[p] = "waiting" THEN 0 ELSE anotherReplyTurn[p]]

NotifyAllWithReady(turn) ==
  /\ qPhase' = [p \in Pages |->
       [s \in Slots |->
         IF qPhase[p][s] = "waiting" THEN "reply_ready" ELSE qPhase[p][s]]]
  /\ qReplyTurn' = [p \in Pages |->
       [s \in Slots |->
         IF qPhase[p][s] = "waiting" THEN turn ELSE qReplyTurn[p][s]]]
  /\ anotherPhase' = [p \in Pages |->
       IF anotherPhase[p] = "waiting" THEN "reply_ready" ELSE anotherPhase[p]]
  /\ anotherReplyTurn' = [p \in Pages |->
       IF anotherPhase[p] = "waiting" THEN turn ELSE anotherReplyTurn[p]]

Init ==
  /\ hostTurn = 0
  /\ hostRunning = FALSE
  /\ hasState = FALSE
  /\ watched = FALSE
  /\ completedTurn = 0
  /\ textsCount = 0
  /\ textsTurn = 0
  /\ requests = 0
  /\ nextGenId = 1
  /\ activeGen = 0
  /\ inFlightGens = {}
  /\ genTurn = [g \in 1..MaxGen |-> 0]
  /\ pageOpen = [p \in Pages |-> TRUE]
  /\ pageTurn = [p \in Pages |-> 0]
  /\ pageRunning = [p \in Pages |-> FALSE]
  /\ pageShownTurn = [p \in Pages |-> 0]
  /\ pageLatestSlot = [p \in Pages |-> MountSlot]
  /\ pageDismissed = [p \in Pages |-> FALSE]
  /\ pageHadParked = [p \in Pages |-> FALSE]
  \* `overlay.tsx:111-124`: each mounted composer asks immediately on mount (MountSlot).
  /\ qPhase = [p \in Pages |-> [s \in Slots |-> IF s = MountSlot THEN "sent" ELSE "idle"]]
  /\ qReplyTurn = [p \in Pages |-> [s \in Slots |-> 0]]
  /\ anotherPhase = [p \in Pages |-> "idle"]
  /\ anotherReplyTurn = [p \in Pages |-> 0]

\* ---------------------------------------------------------------------------
\* Host actions (`dsh-prompt-suggestions/src/host/engine.ts`)
\* ---------------------------------------------------------------------------

\* `engine.ts:115-119`: observe(session, turn/start) resets state, cancels in-flight
\* generation, and wakes parked waiters with `{ state: "none" }`.
HostTurnStart ==
  /\ ~hostRunning
  /\ hostTurn < MaxTurns
  /\ \E p \in Pages : pageOpen[p] /\ ~pageRunning[p] /\ pageTurn[p] = hostTurn
  /\ (WaitForMountWatch => (hostTurn > 0 \/ watched))
  /\ hostTurn' = hostTurn + 1
  /\ hostRunning' = TRUE
  /\ IF hasState THEN
       /\ activeGen' = 0
       /\ completedTurn' = 0
       /\ textsCount' = 0
       /\ textsTurn' = 0
       /\ requests' = 0
       /\ NotifyAllWithNone
     ELSE
       /\ UNCHANGED <<activeGen, completedTurn, textsCount, textsTurn, requests, queryVars>>
  /\ UNCHANGED <<hasState, watched, nextGenId, inFlightGens, genTurn, pageVars>>

\* `engine.ts:120-126` + `198-213`: observe(session, turn/end) with reason "completed".
\* Resets state to completedTurn = hostTurn and starts generation iff `hasState /\ watched`.
HostTurnEnd ==
  /\ hostRunning
  /\ hostRunning' = FALSE
  /\ IF hasState THEN
       /\ completedTurn' = hostTurn
       /\ textsCount' = 0
       /\ textsTurn' = 0
       /\ IF watched /\ nextGenId <= MaxGen THEN
            /\ activeGen' = nextGenId
            /\ nextGenId' = nextGenId + 1
            /\ requests' = 1
            /\ inFlightGens' = inFlightGens \union {nextGenId}
            /\ genTurn' = [genTurn EXCEPT ![nextGenId] = hostTurn]
          ELSE
            /\ activeGen' = 0
            /\ requests' = 0
            /\ UNCHANGED <<nextGenId, inFlightGens, genTurn>>
       /\ NotifyAllWithNone
     ELSE
       /\ UNCHANGED <<completedTurn, textsCount, textsTurn, requests,
                      nextGenId, activeGen, inFlightGens, genTurn, queryVars>>
  /\ UNCHANGED <<hostTurn, hasState, watched, pageVars>>

\* `engine.ts:244, 255-260`: finish(state, controller, text).
\* Ignores stale completions when `state.controller !== controller`.
HostFinishGeneration(g) ==
  /\ g \in inFlightGens
  /\ inFlightGens' = inFlightGens \ {g}
  /\ IF activeGen = g THEN
       /\ activeGen' = 0
       /\ textsCount' = textsCount + 1
       /\ textsTurn' = genTurn[g]
       /\ NotifyAllWithReady(genTurn[g])
     ELSE
       /\ UNCHANGED <<activeGen, textsCount, textsTurn, queryVars>>
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, completedTurn,
                 requests, nextGenId, genTurn, pageVars>>

\* `engine.ts:159-192`: engine.request(sessionId, signal, another=false).
\* Marks session watched; if a generation is active, parks in state.waiters,
\* otherwise returns replyOf(state) immediately.
HostHandleQuery(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "sent"
  /\ hasState' = TRUE
  /\ watched' = TRUE
  /\ IF activeGen # 0 THEN
       /\ qPhase' = [qPhase EXCEPT ![p][s] = "waiting"]
       /\ UNCHANGED qReplyTurn
     ELSE IF textsCount > 0 THEN
       /\ qPhase' = [qPhase EXCEPT ![p][s] = "reply_ready"]
       /\ qReplyTurn' = [qReplyTurn EXCEPT ![p][s] = textsTurn]
     ELSE
       /\ qPhase' = [qPhase EXCEPT ![p][s] = "reply_none"]
       /\ qReplyTurn' = [qReplyTurn EXCEPT ![p][s] = 0]
  /\ UNCHANGED <<hostTurn, hostRunning, completedTurn, textsCount, textsTurn,
                 requests, nextGenId, activeGen, inFlightGens, genTurn,
                 pageVars, anotherPhase, anotherReplyTurn>>

\* `engine.ts:178, 301` + `query.ts:94-96`: ENDPOINT_WAIT_MS expires while generation
\* is still active; waiter is removed from state.waiters and receives `{ state: "pending" }`,
\* causing awaitSuggestion to enter `sleep(RETRY_MS, signal)`.
HostWaitTimeout(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "waiting"
  /\ activeGen # 0
  /\ qPhase' = [qPhase EXCEPT ![p][s] = "sleeping"]
  /\ UNCHANGED <<hostVars, pageVars, qReplyTurn, anotherPhase, anotherReplyTurn>>

\* `engine.ts:159-192` with `another = true` (`overlay.tsx:140`).
HostHandleAnother(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] = "sent"
  /\ hasState' = TRUE
  /\ watched' = TRUE
  /\ LET canStart ==
           /\ textsCount > 0
           /\ completedTurn # 0
           /\ requests < MaxRequestsPerTurn
           /\ activeGen = 0
           /\ nextGenId <= MaxGen
     IN IF canStart THEN
          /\ activeGen' = nextGenId
          /\ nextGenId' = nextGenId + 1
          /\ requests' = requests + 1
          /\ inFlightGens' = inFlightGens \union {nextGenId}
          /\ genTurn' = [genTurn EXCEPT ![nextGenId] = completedTurn]
          /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "waiting"]
          /\ UNCHANGED anotherReplyTurn
        ELSE
          /\ UNCHANGED <<activeGen, nextGenId, requests, inFlightGens, genTurn>>
          /\ IF activeGen # 0 THEN
               /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "waiting"]
               /\ UNCHANGED anotherReplyTurn
             ELSE IF textsCount > 0 THEN
               /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_ready"]
               /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = textsTurn]
             ELSE
               /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_none"]
               /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
  /\ UNCHANGED <<hostTurn, hostRunning, completedTurn, textsCount, textsTurn,
                 pageVars, qPhase, qReplyTurn>>

\* `engine.ts:178, 301` + `query.ts:94-96` for an `another` query.
HostAnotherWaitTimeout(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] = "waiting"
  /\ activeGen # 0
  /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "sleeping"]
  /\ UNCHANGED <<hostVars, pageVars, qPhase, qReplyTurn, anotherReplyTurn>>

\* ---------------------------------------------------------------------------
\* Client actions (`dsh-prompt-suggestions/src/client/overlay.tsx`, `query.ts`)
\* ---------------------------------------------------------------------------

\* `overlay.tsx:91-93, 111-124`: page observes `running: false -> true` for next turn.
\* Calls `hide()` (clearing shown & aborting any `anotherRef`), marks old query effect
\* `latest = false` (without aborting `lifetimeRef`), and starts the "run" query.
PageObserveTurnStart(p) ==
  /\ pageOpen[p]
  /\ ~pageRunning[p]
  /\ pageTurn[p] < hostTurn
  /\ LET nextT == pageTurn[p] + 1
         newSlot == <<nextT, "run">>
         hadAnotherWaiter == anotherPhase[p] = "waiting"
         otherWaiters ==
           (\E p2 \in Pages, s \in Slots : qPhase[p2][s] = "waiting")
           \/ OtherAnotherWaiterExists(p)
     IN /\ pageTurn' = [pageTurn EXCEPT ![p] = nextT]
        /\ pageRunning' = [pageRunning EXCEPT ![p] = TRUE]
        /\ pageShownTurn' = [pageShownTurn EXCEPT ![p] = 0]
        /\ pageLatestSlot' = [pageLatestSlot EXCEPT ![p] = newSlot]
        /\ pageDismissed' = [pageDismissed EXCEPT ![p] = FALSE]
        /\ qPhase' = [qPhase EXCEPT ![p][newSlot] = "sent"]
        /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "idle"]
        /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
        \* `hide()` aborts `anotherRef` (`overlay.tsx:68`); if it was parked and no
        \* other waiter remains, `engine.ts:184-186` cancels the in-flight call.
        /\ IF hadAnotherWaiter /\ activeGen # 0 /\ ~otherWaiters THEN
             /\ activeGen' = 0
             /\ completedTurn' = IF textsCount = 0 THEN 0 ELSE completedTurn
           ELSE
             /\ UNCHANGED <<activeGen, completedTurn>>
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, textsCount, textsTurn,
                 requests, nextGenId, inFlightGens, genTurn,
                 pageOpen, pageHadParked, qReplyTurn>>

\* `overlay.tsx:111-124`: page observes `running: true -> false` after a turn completes.
\* Marks old effect `latest = false` WITHOUT aborting `lifetimeRef`, starts "post" query.
PageObserveTurnEnd(p) ==
  /\ pageOpen[p]
  /\ pageRunning[p]
  /\ (pageTurn[p] < hostTurn \/ ~hostRunning)
  /\ LET newSlot == <<pageTurn[p], "post">>
     IN /\ pageRunning' = [pageRunning EXCEPT ![p] = FALSE]
        /\ pageLatestSlot' = [pageLatestSlot EXCEPT ![p] = newSlot]
        /\ qPhase' = [qPhase EXCEPT ![p][newSlot] = "sent"]
  /\ UNCHANGED <<hostVars, pageOpen, pageTurn, pageShownTurn, pageDismissed,
                 pageHadParked, qReplyTurn, anotherPhase, anotherReplyTurn>>

\* `query.ts:96`: sleep(RETRY_MS) finishes and awaitSuggestion sends the next RPC.
ClientRetryAfterPending(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "sleeping"
  /\ qPhase' = [qPhase EXCEPT ![p][s] = "sent"]
  /\ UNCHANGED <<hostVars, pageVars, qReplyTurn, anotherPhase, anotherReplyTurn>>

\* `query.ts:96, 101`: retry of an `another` query sends `asking = false` (reads status only,
\* never spends a second model request). Modeled here by re-entering HostHandleQuery-like wait.
ClientRetryAnotherAfterPending(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] = "sleeping"
  /\ hasState' = TRUE
  /\ watched' = TRUE
  /\ IF activeGen # 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "waiting"]
       /\ UNCHANGED anotherReplyTurn
     ELSE IF textsCount > 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_ready"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = textsTurn]
     ELSE
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_none"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
  /\ UNCHANGED <<hostTurn, hostRunning, completedTurn, textsCount, textsTurn,
                 requests, nextGenId, activeGen, inFlightGens, genTurn,
                 pageVars, qPhase, qReplyTurn>>

\* `overlay.tsx:115-120`: terminal reply arrives at browser. Applied iff `latest === true`.
ClientDeliverReply(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] \in {"reply_none", "reply_ready"}
  /\ qPhase' = [qPhase EXCEPT ![p][s] = "done"]
  /\ IF pageLatestSlot[p] = s THEN
       pageShownTurn' = [pageShownTurn EXCEPT ![p] =
         IF qPhase[p][s] = "reply_ready" THEN qReplyTurn[p][s] ELSE 0]
     ELSE
       UNCHANGED pageShownTurn
  /\ UNCHANGED <<hostVars, pageOpen, pageTurn, pageRunning, pageLatestSlot,
                 pageDismissed, pageHadParked, qReplyTurn, anotherPhase, anotherReplyTurn>>

\* `overlay.tsx:130-147`: user presses Down Arrow while a suggestion is visible.
PageRequestAnother(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ ~pageRunning[p]
  /\ pageShownTurn[p] > 0
  /\ anotherPhase[p] = "idle"
  /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "sent"]
  /\ UNCHANGED <<hostVars, pageVars, qPhase, qReplyTurn, anotherReplyTurn>>

\* `overlay.tsx:140-146`: terminal reply to `next()` arrives at browser.
ClientDeliverAnother(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] \in {"reply_none", "reply_ready"}
  /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "done"]
  /\ IF anotherPhase[p] = "reply_ready" THEN
       pageShownTurn' = [pageShownTurn EXCEPT ![p] = anotherReplyTurn[p]]
     ELSE
       UNCHANGED pageShownTurn
  /\ UNCHANGED <<hostVars, pageOpen, pageTurn, pageRunning, pageLatestSlot,
                 pageDismissed, pageHadParked, qPhase, qReplyTurn, anotherReplyTurn>>

\* `overlay.tsx:67-71, 199-203`: user presses Escape -> `hide()` clears shown and
\* aborts `anotherRef.current` (does NOT abort `lifetimeRef`).
PageDismiss(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ ~pageRunning[p]
  /\ pageShownTurn[p] > 0
  /\ LET hadAnotherWaiter == anotherPhase[p] = "waiting"
         otherWaiters ==
           (\E p2 \in Pages, s \in Slots : qPhase[p2][s] = "waiting")
           \/ OtherAnotherWaiterExists(p)
     IN /\ pageShownTurn' = [pageShownTurn EXCEPT ![p] = 0]
        /\ pageDismissed' = [pageDismissed EXCEPT ![p] = TRUE]
        /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "idle"]
        /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
        /\ IF hadAnotherWaiter /\ activeGen # 0 /\ ~otherWaiters THEN
             /\ activeGen' = 0
             /\ completedTurn' = IF textsCount = 0 THEN 0 ELSE completedTurn
           ELSE
             /\ UNCHANGED <<activeGen, completedTurn>>
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, textsCount, textsTurn,
                 requests, nextGenId, inFlightGens, genTurn,
                 pageOpen, pageTurn, pageRunning, pageLatestSlot, pageHadParked,
                 qPhase, qReplyTurn>>

\* `overlay.tsx:89, 97-101` + `engine.ts:184-187`: page unmounts / switches session /
\* disables. Aborts `lifetimeRef` and `anotherRef`. On Host, if this page had a parked
\* waiter and `state.waiters.size === 0` after removing this page's waiters, Host calls
\* `this.cancel(state)` and clears `completedTurn` when `texts.length === 0`.
PageLeave(p) ==
  /\ pageOpen[p]
  /\ LET hadWaiter ==
           (\E s \in Slots : qPhase[p][s] = "waiting") \/ (anotherPhase[p] = "waiting")
     IN /\ pageOpen' = [pageOpen EXCEPT ![p] = FALSE]
        /\ pageShownTurn' = [pageShownTurn EXCEPT ![p] = 0]
        /\ pageHadParked' = [pageHadParked EXCEPT ![p] = pageHadParked[p] \/ hadWaiter]
        /\ qPhase' = [qPhase EXCEPT ![p] =
             [s \in Slots |-> IF qPhase[p][s] = "idle" THEN "idle" ELSE "done"]]
        /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "done"]
        /\ IF hadWaiter /\ activeGen # 0 /\ ~AnyOtherWaiterExists(p) THEN
             /\ activeGen' = 0
             /\ completedTurn' = IF textsCount = 0 THEN 0 ELSE completedTurn
           ELSE
             /\ UNCHANGED <<activeGen, completedTurn>>
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, textsCount, textsTurn,
                 requests, nextGenId, inFlightGens, genTurn,
                 pageTurn, pageRunning, pageLatestSlot, pageDismissed,
                 qReplyTurn, anotherReplyTurn>>

\* Valid terminal stuttering step so TLC's deadlock check only flags unintended deadlocks.
Done ==
  /\ ~hostRunning
  /\ inFlightGens = {}
  /\ \/ \A p \in Pages : ~pageOpen[p]
     \/ /\ hostTurn = MaxTurns
        /\ \A p \in Pages :
             ~pageOpen[p] \/
               /\ pageTurn[p] = MaxTurns
               /\ ~pageRunning[p]
               /\ \A s \in Slots : qPhase[p][s] \in {"idle", "done"}
               /\ anotherPhase[p] \in {"idle", "done"}
  /\ UNCHANGED vars

Next ==
  \/ HostTurnStart
  \/ HostTurnEnd
  \/ \E g \in 1..MaxGen : HostFinishGeneration(g)
  \/ \E p \in Pages : PageObserveTurnStart(p)
  \/ \E p \in Pages : PageObserveTurnEnd(p)
  \/ \E p \in Pages, s \in Slots : HostHandleQuery(p, s)
  \/ \E p \in Pages, s \in Slots : HostWaitTimeout(p, s)
  \/ \E p \in Pages, s \in Slots : ClientRetryAfterPending(p, s)
  \/ \E p \in Pages, s \in Slots : ClientDeliverReply(p, s)
  \/ \E p \in Pages : PageRequestAnother(p)
  \/ \E p \in Pages : HostHandleAnother(p)
  \/ \E p \in Pages : HostAnotherWaitTimeout(p)
  \/ \E p \in Pages : ClientRetryAnotherAfterPending(p)
  \/ \E p \in Pages : ClientDeliverAnother(p)
  \/ \E p \in Pages : PageDismiss(p)
  \/ \E p \in Pages : PageLeave(p)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Invariants (safety properties verified over every reachable interleaving)
\* ---------------------------------------------------------------------------

\* 1. Host never runs a generation outside an eligible completed turn or over budget.
GenerationMatchesHostState ==
  /\ requests <= MaxRequestsPerTurn
  /\ textsCount <= requests
  /\ (activeGen # 0 => completedTurn # 0 /\ ~hostRunning /\ watched /\ requests >= 1)
  /\ (hostRunning => activeGen = 0 /\ completedTurn = 0 /\ textsCount = 0 /\ requests = 0)
  /\ (textsCount > 0 => textsTurn = completedTurn)

\* `overlay.tsx:63-64`: ghost text is painted (`visible`) only when open, non-blank, and not running.
PageVisibleTurn(p) ==
  IF pageOpen[p] /\ ~pageRunning[p] /\ pageTurn[p] > 0 THEN pageShownTurn[p] ELSE 0

\* 2. A page never paints a suggestion while closed, blank, or running, and once it has
\*    observed the latest completed turn it never paints an older turn's suggestion.
NoStaleSuggestionDisplayed ==
  \A p \in Pages :
    /\ (~pageOpen[p] \/ pageRunning[p] \/ pageTurn[p] = 0) => PageVisibleTurn(p) = 0
    /\ (pageOpen[p] /\ ~pageRunning[p] /\ pageTurn[p] = hostTurn /\ hostTurn > 0 /\ ~hostRunning)
         => PageVisibleTurn(p) \in {0, hostTurn}

\* 3. Core promise from `6660e46` and `engine.ts:181`:
\*    Once a turn completes and an open page (that never dismissed suggestions) finishes
\*    its post-turn query while no newer turn has started, it must hold that turn's suggestion
\*    rather than silently settling on `{ state: "none" }`.
NoLostSuggestionForOpenPage ==
  (hostTurn > 0 /\ ~hostRunning) =>
    \A p \in Pages :
      ( /\ pageOpen[p]
        /\ ~pageDismissed[p]
        /\ pageTurn[p] = hostTurn
        /\ ~pageRunning[p]
        /\ qPhase[p][<<hostTurn, "post">>] = "done"
        /\ activeGen = 0
      ) => pageShownTurn[p] = hostTurn

\* 4. Resource hygiene (`engine.ts:179-187`):
\*    Once every page has left and at least one parked waiter aborted, the Host does not
\*    leave an orphan generation running.
NoOrphanGenerationAfterAllPagesLeave ==
  ((\A p \in Pages : ~pageOpen[p]) /\ (\E p \in Pages : pageHadParked[p]))
    => activeGen = 0

=============================================================================
