# Tasks

## 1. Report responses during Ollama retries

- [x] 1.1 Extend the existing Ollama 429-then-200 scenario with the provider hook fixture and a `Retry-After` header. Run it with the current adapter and observe that the extension receives only 200.
- [x] 1.2 Await `onResponse` for each received response before deciding whether to retry. Keep callback errors outside the transport retry handler. Run the scenario and verify that Pi reports 429 with its header followed by 200 exactly once each, and the turn succeeds after two requests.
- [x] 1.3 Record a patch release intent for `@indexyz/pi-custom-provider` describing the newly visible retry responses. Confirm the intent names that package.

## 2. Verify the packaged adapter

- [x] 2.1 Pass the package formatting, lint and workspace checks, the packed plugin load check, and the Pi end-to-end suite on Pi 1.7.0.
