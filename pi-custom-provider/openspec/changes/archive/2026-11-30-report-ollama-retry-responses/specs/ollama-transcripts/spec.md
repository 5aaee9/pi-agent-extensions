## ADDED Requirements

### Requirement: Each Ollama chat response is observable

The Ollama chat adapter SHALL call and await the caller's `onResponse` once per HTTP response, in request order, with that response's status, headers, and the selected model. It SHALL complete the callback before reading the response body or retrying. A callback failure SHALL end the stream with that error.

#### Scenario: Ollama rate-limits a request and the retry succeeds

- **WHEN** a chat request receives HTTP 429 with a `Retry-After` header and the configured retry receives HTTP 200
- **THEN** a Pi extension observing `after_provider_response` receives 429 with the supplied header, followed by 200, once each
- **AND** the turn completes with the successful reply

#### Scenario: A connection fails before Ollama responds

- **WHEN** a connection attempt fails before receiving an HTTP response and the retry receives HTTP 200
- **THEN** the observer receives a single response with status 200

#### Scenario: The response callback rejects

- **WHEN** the caller's `onResponse` rejects while handling a retryable HTTP response
- **THEN** the chat stream ends with the callback's error and the adapter sends no further attempt
