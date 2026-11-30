# Design

## Context

`streamOllamaChat` catches transport failures around `fetchImpl`. After a response arrives, the loop either cancels its body for a retry or exits to process the final response. The current callback runs after the loop.

## Decisions

Await the existing callback inside the loop, immediately after the transport error handler and before inspecting the status for a retry. This placement exposes the headers while the response is available and preserves the existing behavior when a caller rejects the callback. Including it in the transport error handler would resend a request after an observer failure.

Reuse the existing Pi hook fixture and Ollama retry scenario to observe the ordered notifications. Include the daemon's `Retry-After` value in the 429 notification so that the assertion covers both the status and the headers of the intermediate attempt.
