# Design

## Surface progress guard

Extend per-session state with a blocked pressure marker containing the effective route, threshold, and the current surface node sequence. Before measuring pressure, skip only when the marker still matches all three values. A new appended message or a successful replacement changes the surface sequence and clears the block implicitly. A changed threshold or route also bypasses the marker.

The node sequence is used instead of a log revision because compaction start/end records are not model-visible content. The guard therefore remains stable across backend failure bookkeeping while responding to new prompts, tool results, and successful replacements.

## Bounded pressure attempts

After the first pressure crossing, the hook may call `compactRegion` more than once in the same pre-step, up to a small fixed number of attempts. After each successful call it remeasures the session. It stops when pressure is at or below the threshold. If the backend succeeds without changing the surface, the selected range is unavailable, or the backend rejects the call, it records the current surface as blocked and does not retry the unchanged surface on later steps.

Failures continue to be contained by the existing hook. The original failure is logged once per session. New surface content permits a later attempt, so a transient failure does not disable the plugin for the remainder of the session.

## Compatibility

No command, configuration field, backend lookup, or client behavior changes. The backend continues to own summary generation and durable compaction records.
