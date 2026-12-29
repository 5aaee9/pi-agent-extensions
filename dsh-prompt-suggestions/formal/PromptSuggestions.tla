-------------------------- MODULE PromptSuggestions --------------------------
(*
 * Formal model of the asynchronous client/host suggestion query and cancellation
 * protocol in `@indexyz/dsh-prompt-suggestions`.
 *
 * Synced to commit: 1eae35f6be0b5856f2dd153c9aed9dba733c19d1
 *
 * Covered source files and functions:
 * - dsh-prompt-suggestions/src/host/engine.ts
 *     SuggestionEngine.observe, SuggestionEngine.request (watcherId, leave,
 *     another, anotherWait), SuggestionEngine.startGeneration,
 *     SuggestionEngine.runGeneration, SuggestionEngine.finish,
 *     SuggestionEngine.cancel, SuggestionEngine.reset,
 *     SuggestionEngine.notify, SuggestionEngine.waitForChange, replyOf
 * - dsh-prompt-suggestions/src/host/route.ts
 *     handleSuggestionRequest (watcherId, leave, another, anotherWait parsing)
 * - dsh-prompt-suggestions/src/client/overlay.tsx
 *     SuggestionOverlay (lifetimeRef + watcherRef effect with leaveSuggestion,
 *     query effect with `latest` flag, `hide()`, `next()` for Down Arrow)
 * - dsh-prompt-suggestions/src/client/query.ts
 *     awaitSuggestion (ENDPOINT_WAIT_MS `pending` retry loop with RETRY_MS sleep
 *     and `anotherWait` retries), leaveSuggestion
 *)

EXTENDS Integers, FiniteSets

CONSTANTS
  Pages,              \* Set of browser pages viewing the same session (e.g. {"p1"} or {"p1", "p2"})
  MaxTurns,           \* Maximum completed turns to explore (e.g. 1 or 2)
  MaxRequestsPerTurn, \* Bounded model of MAX_REQUESTS_PER_TURN (4 in constants.ts)
  MaxGen,             \* Upper bound on distinct generation controller IDs
  WaitForMountWatch,  \* TRUE: first turn waits until every open page's mount query registered its watcherId
                      \* FALSE: first turn may start/end before mount queries arrive on the wire
  ModelAnother        \* TRUE: model Down Arrow (`next()`, another=true / anotherWait=true) and Escape (`hide()`)

ASSUME
  /\ Pages # {}
  /\ MaxTurns >= 1
  /\ MaxRequestsPerTurn >= 1
  /\ MaxGen >= MaxTurns * MaxRequestsPerTurn
  /\ WaitForMountWatch \in BOOLEAN
  /\ ModelAnother \in BOOLEAN

\* Query effect slots per page (`overlay.tsx`):
\*   <<0, "mount">> -> initial mount query (blank=TRUE, running=FALSE)
\*   <<t, "run">>   -> query sent when page observes turn t starting (running=TRUE)
\*   <<t, "post">>  -> query sent when page observes turn t ending (running=FALSE)
MountSlot == <<0, "mount">>
Slots == {MountSlot} \union ((1..MaxTurns) \X {"run", "post"})

\* `woken` models `notify(state)` resolving `waitForChange()` BEFORE `request()` resumes
\* its async continuation to read `replyOf(state)` (`engine.ts`).
QueryPhases == {"idle", "sent", "waiting", "woken", "sleeping", "reply_none", "reply_ready", "done"}

VARIABLES
  \* Host session timeline
  hostTurn,        \* 0..MaxTurns: latest turn emitted by the session
  hostRunning,     \* BOOLEAN: TRUE between turn/start and turn/end

  \* Host SuggestionEngine per-session state (`engine.ts`)
  hasState,        \* BOOLEAN: this.states.has(session.id)
  watched,         \* BOOLEAN: state.watched
  watchers,        \* SUBSET Pages: state.watchers (open composer lifetimes in current turn)
  priorWatchers,   \* SUBSET Pages: state.priorWatchers (rotated from watchers on turn/start)
  completedTurn,   \* 0..MaxTurns: state.completedTurn (0 = undefined)
  textsCount,      \* 0..MaxRequestsPerTurn: state.texts.length
  textsTurn,       \* 0..MaxTurns: turn that produced state.texts (0 when empty)
  requests,        \* 0..MaxRequestsPerTurn: state.requests
  nextGenId,       \* 1..(MaxGen + 1): monotonic AbortController identity allocator
  activeGen,       \* 0..MaxGen: state.controller (0 = undefined)
  inFlightGens,    \* SUBSET (1..MaxGen): async runGeneration promises still in flight
  genTurn,         \* [1..MaxGen -> 0..MaxTurns]: turn each generation belongs to

  \* Per-page SuggestionOverlay state (`overlay.tsx`)
  pageOpen,        \* [Pages -> BOOLEAN]: overlay mounted on this session (`lifetimeRef` not aborted)
  pageTurn,        \* [Pages -> 0..MaxTurns]: latest turn observed via useSession
  pageRunning,     \* [Pages -> BOOLEAN]: useSession(s => s.running)
  pageShownTurn,   \* [Pages -> 0..MaxTurns]: turn whose suggestion is in `shown` (0 = NOTHING)
  pageLatestSlot,  \* [Pages -> Slots]: query effect run whose closure still has `latest === true`
  pageDismissed,   \* [Pages -> BOOLEAN]: user explicitly dismissed via Escape (`hide()`)
  pageHadParked,   \* [Pages -> BOOLEAN]: page left after being watched/parked (for orphan-gen check)

  \* Per-page, per-slot normal query RPC state (`query.ts` + `engine.ts`)
  qPhase,          \* [Pages -> [Slots -> QueryPhases]]
  qReplyTurn,      \* [Pages -> [Slots -> 0..MaxTurns]]

  \* Per-page Down Arrow (`another` / `anotherWait`) query state (`overlay.tsx` + `query.ts`)
  anotherPhase,    \* [Pages -> QueryPhases]
  anotherReplyTurn \* [Pages -> 0..MaxTurns]

hostVars == <<hostTurn, hostRunning, hasState, watched, watchers, priorWatchers, completedTurn,
              textsCount, textsTurn, requests, nextGenId, activeGen, inFlightGens, genTurn>>
pageVars == <<pageOpen, pageTurn, pageRunning, pageShownTurn, pageLatestSlot,
              pageDismissed, pageHadParked>>
queryVars == <<qPhase, qReplyTurn, anotherPhase, anotherReplyTurn>>
vars == <<hostVars, pageVars, queryVars>>

TypeOK ==
  /\ hostTurn \in 0..MaxTurns
  /\ hostRunning \in BOOLEAN
  /\ hasState \in BOOLEAN
  /\ watched \in BOOLEAN
  /\ watchers \subseteq Pages
  /\ priorWatchers \subseteq Pages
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

\* Helper: `engine.ts` notify(state) resolves `waitForChange()` without capturing `replyOf(state)`.
\* Each woken continuation reads the live Host state in `HostResumeWaiter` / `HostResumeAnotherWaiter`.
WakeAllWaiters ==
  /\ qPhase' = [p \in Pages |->
       [s \in Slots |->
         IF qPhase[p][s] = "waiting" THEN "woken" ELSE qPhase[p][s]]]
  /\ anotherPhase' = [p \in Pages |->
       IF anotherPhase[p] = "waiting" THEN "woken" ELSE anotherPhase[p]]
  /\ UNCHANGED <<qReplyTurn, anotherReplyTurn>>

Init ==
  /\ hostTurn = 0
  /\ hostRunning = FALSE
  /\ hasState = FALSE
  /\ watched = FALSE
  /\ watchers = {}
  /\ priorWatchers = {}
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
  \* `overlay.tsx`: each mounted composer asks immediately on mount (MountSlot).
  /\ qPhase = [p \in Pages |-> [s \in Slots |-> IF s = MountSlot THEN "sent" ELSE "idle"]]
  /\ qReplyTurn = [p \in Pages |-> [s \in Slots |-> 0]]
  /\ anotherPhase = [p \in Pages |-> "idle"]
  /\ anotherReplyTurn = [p \in Pages |-> 0]

\* ---------------------------------------------------------------------------
\* Host actions (`dsh-prompt-suggestions/src/host/engine.ts`)
\* ---------------------------------------------------------------------------

\* `engine.ts`: observe(session, turn/start) resets state, rotates watchers to priorWatchers
\* (purging abruptly closed tabs), cancels in-flight generation, and wakes waiters.
HostTurnStart ==
  /\ ~hostRunning
  /\ hostTurn < MaxTurns
  /\ \E p \in Pages : pageOpen[p] /\ ~pageRunning[p] /\ pageTurn[p] = hostTurn
  /\ (WaitForMountWatch => (hostTurn > 0 \/ (\A p \in Pages : ~pageOpen[p] \/ p \in watchers)))
  /\ hostTurn' = hostTurn + 1
  /\ hostRunning' = TRUE
  /\ IF hasState THEN
       /\ activeGen' = 0
       /\ priorWatchers' = watchers
       /\ watchers' = {}
       /\ completedTurn' = 0
       /\ textsCount' = 0
       /\ textsTurn' = 0
       /\ requests' = 0
       /\ WakeAllWaiters
     ELSE
       /\ UNCHANGED <<activeGen, watchers, priorWatchers, completedTurn, textsCount,
                      textsTurn, requests, queryVars>>
  /\ UNCHANGED <<hasState, watched, nextGenId, inFlightGens, genTurn, pageVars>>

\* `engine.ts`: observe(session, turn/end) with reason "completed".
\* Resets state to completedTurn = hostTurn (preserving current-turn watchers) and starts
\* generation iff `hasState /\ watched`. Under multi-page `WaitForMountWatch`, every open
\* page checks in during the running turn before the reply ends.
HostTurnEnd ==
  /\ hostRunning
  /\ ((WaitForMountWatch /\ Cardinality(Pages) > 1) => (\A p \in Pages : ~pageOpen[p] \/ p \in watchers))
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
       /\ WakeAllWaiters
     ELSE
       /\ UNCHANGED <<completedTurn, textsCount, textsTurn, requests,
                      nextGenId, activeGen, inFlightGens, genTurn, queryVars>>
  /\ UNCHANGED <<hostTurn, hasState, watched, watchers, priorWatchers, pageVars>>

\* `engine.ts`: finish(state, controller, text).
\* Ignores stale completions when `state.controller !== controller`.
HostFinishGeneration(g) ==
  /\ g \in inFlightGens
  /\ inFlightGens' = inFlightGens \ {g}
  /\ IF activeGen = g THEN
       /\ activeGen' = 0
       /\ textsCount' = textsCount + 1
       /\ textsTurn' = genTurn[g]
       /\ WakeAllWaiters
     ELSE
       /\ UNCHANGED <<activeGen, textsCount, textsTurn, queryVars>>
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, watchers, priorWatchers,
                 completedTurn, requests, nextGenId, genTurn, pageVars>>

\* `engine.ts`: engine.request(sessionId, signal, { watcherId }) for a normal query.
\* Marks session watched, promotes watcherId into `watchers`, and either parks or replies.
HostHandleQuery(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "sent"
  /\ hasState' = TRUE
  /\ watched' = TRUE
  /\ watchers' = watchers \union {p}
  /\ priorWatchers' = priorWatchers \ {p}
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

\* `engine.ts`: async continuation after `await waitForChange()` resolves.
\* Reads the live `replyOf(state)` at resumption time (`pending` -> `sleeping`, `ready`, or `none`).
HostResumeWaiter(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "woken"
  /\ IF activeGen # 0 THEN
       /\ qPhase' = [qPhase EXCEPT ![p][s] = "sleeping"]
       /\ UNCHANGED qReplyTurn
     ELSE IF textsCount > 0 THEN
       /\ qPhase' = [qPhase EXCEPT ![p][s] = "reply_ready"]
       /\ qReplyTurn' = [qReplyTurn EXCEPT ![p][s] = textsTurn]
     ELSE
       /\ qPhase' = [qPhase EXCEPT ![p][s] = "reply_none"]
       /\ qReplyTurn' = [qReplyTurn EXCEPT ![p][s] = 0]
  /\ UNCHANGED <<hostVars, pageVars, anotherPhase, anotherReplyTurn>>

\* `engine.ts` + `query.ts`: ENDPOINT_WAIT_MS expires while generation is still active;
\* waiter is removed from state.waiters and receives `{ state: "pending" }` -> `sleep(RETRY_MS)`.
HostWaitTimeout(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "waiting"
  /\ activeGen # 0
  /\ qPhase' = [qPhase EXCEPT ![p][s] = "sleeping"]
  /\ UNCHANGED <<hostVars, pageVars, qReplyTurn, anotherPhase, anotherReplyTurn>>

\* `engine.ts`: engine.request(sessionId, signal, { another: true }).
\* When `state.texts.length === 0`, returns `{ state: "none" }` immediately without parking.
HostHandleAnother(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] = "sent"
  /\ hasState' = TRUE
  /\ watched' = TRUE
  /\ IF textsCount = 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_none"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
       /\ UNCHANGED <<activeGen, nextGenId, requests, inFlightGens, genTurn>>
     ELSE
       LET canStart ==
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
               ELSE
                 /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_ready"]
                 /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = textsTurn]
  /\ UNCHANGED <<hostTurn, hostRunning, watchers, priorWatchers, completedTurn, textsCount,
                 textsTurn, pageVars, qPhase, qReplyTurn>>

\* `engine.ts`: async continuation after `waitForChange()` resolves for an `another` query.
HostResumeAnotherWaiter(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] = "woken"
  /\ IF activeGen # 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "sleeping"]
       /\ UNCHANGED anotherReplyTurn
     ELSE IF textsCount > 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_ready"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = textsTurn]
     ELSE
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_none"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
  /\ UNCHANGED <<hostVars, pageVars, qPhase, qReplyTurn>>

\* `engine.ts` + `query.ts` for an `another` query hitting ENDPOINT_WAIT_MS.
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

\* `overlay.tsx`: page observes `running: false -> true` for next turn.
\* Calls `hide()` (clearing shown & aborting `anotherRef`), marks old query effect
\* `latest = false` (without aborting `lifetimeRef`), and starts the "run" query.
PageObserveTurnStart(p) ==
  /\ pageOpen[p]
  /\ ~pageRunning[p]
  /\ pageTurn[p] < hostTurn
  /\ LET nextT == pageTurn[p] + 1
         newSlot == <<nextT, "run">>
         hadAnotherWaiter == anotherPhase[p] \in {"waiting", "woken"}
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
        \* `engine.ts`: an aborted `another` query cancels only when `texts.length > 0`
        \* and `waiters.size === 0`; it never cancels a fresh turn's initial generation.
        /\ IF hadAnotherWaiter /\ activeGen # 0 /\ textsCount > 0 /\ ~otherWaiters THEN
             activeGen' = 0
           ELSE
             UNCHANGED activeGen
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, watchers, priorWatchers, completedTurn,
                 textsCount, textsTurn, requests, nextGenId, inFlightGens, genTurn,
                 pageOpen, pageHadParked, qReplyTurn>>

\* `overlay.tsx`: page observes `running: true -> false` after a turn completes.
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

\* `query.ts`: sleep(RETRY_MS) finishes and awaitSuggestion sends the next RPC.
ClientRetryAfterPending(p, s) ==
  /\ pageOpen[p]
  /\ qPhase[p][s] = "sleeping"
  /\ qPhase' = [qPhase EXCEPT ![p][s] = "sent"]
  /\ UNCHANGED <<hostVars, pageVars, qReplyTurn, anotherPhase, anotherReplyTurn>>

\* `query.ts` + `engine.ts`: retry of an `another` query sends `{ anotherWait: true }`.
\* Never spends a second model request, and returns `none` immediately when `textsCount = 0`.
ClientRetryAnotherAfterPending(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] = "sleeping"
  /\ hasState' = TRUE
  /\ watched' = TRUE
  /\ IF textsCount = 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_none"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
     ELSE IF activeGen # 0 THEN
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "waiting"]
       /\ UNCHANGED anotherReplyTurn
     ELSE
       /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "reply_ready"]
       /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = textsTurn]
  /\ UNCHANGED <<hostTurn, hostRunning, watchers, priorWatchers, completedTurn, textsCount,
                 textsTurn, requests, nextGenId, activeGen, inFlightGens, genTurn,
                 pageVars, qPhase, qReplyTurn>>

\* `overlay.tsx`: terminal reply arrives at browser. Applied iff `latest === true`.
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

\* `overlay.tsx`: user presses Down Arrow while a suggestion is visible and `asking === false`.
PageRequestAnother(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ ~pageRunning[p]
  /\ pageShownTurn[p] > 0
  /\ anotherPhase[p] = "idle"
  /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "sent"]
  /\ UNCHANGED <<hostVars, pageVars, qPhase, qReplyTurn, anotherReplyTurn>>

\* `overlay.tsx`: terminal reply to `next()` arrives at browser, clearing `asking` so
\* the user can press Down Arrow again in the same turn (including past MaxRequestsPerTurn).
ClientDeliverAnother(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ anotherPhase[p] \in {"reply_none", "reply_ready"}
  /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "idle"]
  /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
  /\ IF anotherPhase[p] = "reply_ready" THEN
       pageShownTurn' = [pageShownTurn EXCEPT ![p] = anotherReplyTurn[p]]
     ELSE
       UNCHANGED pageShownTurn
  /\ UNCHANGED <<hostVars, pageOpen, pageTurn, pageRunning, pageLatestSlot,
                 pageDismissed, pageHadParked, qPhase, qReplyTurn>>

\* `overlay.tsx`: user presses Escape -> `hide()` clears shown and aborts `anotherRef`
\* (does NOT abort `lifetimeRef` or remove the page from `watchers`).
PageDismiss(p) ==
  /\ ModelAnother
  /\ pageOpen[p]
  /\ ~pageRunning[p]
  /\ pageShownTurn[p] > 0
  /\ LET hadAnotherWaiter == anotherPhase[p] \in {"waiting", "woken"}
         otherWaiters ==
           (\E p2 \in Pages, s \in Slots : qPhase[p2][s] = "waiting")
           \/ OtherAnotherWaiterExists(p)
     IN /\ pageShownTurn' = [pageShownTurn EXCEPT ![p] = 0]
        /\ pageDismissed' = [pageDismissed EXCEPT ![p] = TRUE]
        /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "idle"]
        /\ anotherReplyTurn' = [anotherReplyTurn EXCEPT ![p] = 0]
        /\ IF hadAnotherWaiter /\ activeGen # 0 /\ textsCount > 0 /\ ~otherWaiters THEN
             activeGen' = 0
           ELSE
             UNCHANGED activeGen
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, watched, watchers, priorWatchers, completedTurn,
                 textsCount, textsTurn, requests, nextGenId, inFlightGens, genTurn,
                 pageOpen, pageTurn, pageRunning, pageLatestSlot, pageHadParked,
                 qPhase, qReplyTurn>>

\* `overlay.tsx` + `engine.ts`: page unmounts / switches session / disables.
\* Aborts `lifetimeRef` and `anotherRef`, and sends `leaveSuggestion(watcherId)`.
\* Host removes `p` from `watchers` and `priorWatchers`, cancels `activeGen` iff no
\* current watcher or waiter remains, and clears `watched` once `priorWatchers` is also empty.
PageLeave(p) ==
  /\ pageOpen[p]
  /\ LET hadPresence ==
           (p \in watchers)
           \/ (p \in priorWatchers)
           \/ (\E s \in Slots : qPhase[p][s] \in {"waiting", "woken"})
           \/ (anotherPhase[p] \in {"waiting", "woken"})
         remainingWatchers == watchers \ {p}
         remainingPrior == priorWatchers \ {p}
     IN /\ pageOpen' = [pageOpen EXCEPT ![p] = FALSE]
        /\ pageShownTurn' = [pageShownTurn EXCEPT ![p] = 0]
        /\ pageHadParked' = [pageHadParked EXCEPT ![p] = pageHadParked[p] \/ hadPresence]
        /\ watchers' = remainingWatchers
        /\ priorWatchers' = remainingPrior
        /\ watched' = IF hadPresence /\ remainingWatchers = {} /\ remainingPrior = {} /\ ~AnyOtherWaiterExists(p)
                      THEN FALSE
                      ELSE watched
        /\ qPhase' = [qPhase EXCEPT ![p] =
             [s \in Slots |-> IF qPhase[p][s] = "idle" THEN "idle" ELSE "done"]]
        /\ anotherPhase' = [anotherPhase EXCEPT ![p] = "done"]
        /\ IF hadPresence /\ activeGen # 0 /\ remainingWatchers = {} /\ ~AnyOtherWaiterExists(p) THEN
             /\ activeGen' = 0
             /\ completedTurn' = IF textsCount = 0 THEN 0 ELSE completedTurn
           ELSE
             /\ UNCHANGED <<activeGen, completedTurn>>
  /\ UNCHANGED <<hostTurn, hostRunning, hasState, textsCount, textsTurn,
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
  \/ \E p \in Pages, s \in Slots : HostResumeWaiter(p, s)
  \/ \E p \in Pages, s \in Slots : HostWaitTimeout(p, s)
  \/ \E p \in Pages, s \in Slots : ClientRetryAfterPending(p, s)
  \/ \E p \in Pages, s \in Slots : ClientDeliverReply(p, s)
  \/ \E p \in Pages : PageRequestAnother(p)
  \/ \E p \in Pages : HostHandleAnother(p)
  \/ \E p \in Pages : HostResumeAnotherWaiter(p)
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

\* `overlay.tsx`: ghost text is painted (`visible`) only when open, non-blank, and not running.
PageVisibleTurn(p) ==
  IF pageOpen[p] /\ ~pageRunning[p] /\ pageTurn[p] > 0 THEN pageShownTurn[p] ELSE 0

\* 2. A page never paints a suggestion while closed, blank, or running, and once it has
\*    observed the latest completed turn it never paints an older turn's suggestion.
NoStaleSuggestionDisplayed ==
  \A p \in Pages :
    /\ (~pageOpen[p] \/ pageRunning[p] \/ pageTurn[p] = 0) => PageVisibleTurn(p) = 0
    /\ (pageOpen[p] /\ ~pageRunning[p] /\ pageTurn[p] = hostTurn /\ hostTurn > 0 /\ ~hostRunning)
         => PageVisibleTurn(p) \in {0, hostTurn}

\* 3. Core promise from `6660e46` and `engine.ts`:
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

\* 4. Resource hygiene (`engine.ts`):
\*    Once every page has left after being watched or parked, the Host does not leave
\*    an orphan generation running.
NoOrphanGenerationAfterAllPagesLeave ==
  ((\A p \in Pages : ~pageOpen[p]) /\ (\E p \in Pages : pageHadParked[p]))
    => activeGen = 0

=============================================================================
