# @indexyz/pi-model-trace

Compare a Pi provider's numeric replies with the bundled [Dubias](https://lm.ikale.io/docs/sdk/) reference set. A match is evidence about these requests, not proof of a model's identity.

## Install

```bash
pi install npm:@indexyz/pi-model-trace
```

Releases are tagged `@indexyz/pi-model-trace@<version>`. Requires Pi 1.5.0 or newer. Session usage accounting requires Pi 1.8.0 or newer.

## Usage

```text
/model-trace                  # current model
/model-trace provider/id      # registered model
/model-trace id               # unique available ID
```

The command waits for Pi to be idle, then sends three concurrent challenges through the current model registry. Each asks for 292–332 integers between 1 and 355. Only that challenge is provided: no conversation history, system prompt, project files or tools. The selected thinking level is adjusted to the target's supported levels and kept across retries. A provider or virtual route can change the actual model or effort. Direct requests skip normal agent hooks, including any session-affinity headers, prompt transformations, service tiers and custom thinking budgets those hooks or session settings provide. A probe may therefore follow a different route than an ordinary chat turn.

The probes consume quota. A provider error, including an HTTP error, retries the same challenge once. A ten-minute deadline or more than 1 MiB of decoded text, thinking and tool arguments ends that attempt without retry. Provider-internal retries and cancellation support vary. Only successful answer text contributes to attribution, not marked commentary, reasoning or failed, cancelled or truncated replies. Reported tokens and costs include billed retries and are attributed to the responding model in `/session` where supported. Local limits count usage already received; charges reported only after cancellation may be missing. Switching or closing a session cancels the batch; idle commands do not necessarily have a Pi abort signal. There is no child process or `PI_MODEL_TRACE_BIN` override.

## Results and privacy

Live counts in Pi’s status area are provisional. Some providers identify commentary only after streaming it, so the final answer count can be lower. The interactive report distinguishes the requested target, provider-reported identities and the closest reference candidates. Three valid replies and matching calibration allow closed-set probabilities. Partial or uncalibrated rankings show scores only. Unscorable replies or sequences unlike reference model behavior receive no ranking. Family totals sum all calibrated candidates and can favor a different family than the first model. Unlisted models can still match a candidate. Different snapshots are not directly comparable.

Reports are local `model-trace` custom entries, not messages sent in future prompts. RPC clients read `get_entries` instead of `get_messages`; entry data contains `model`, `elapsedSeconds`, `decision` and the Chinese `report`. Pi can keep a trace-only session in memory until there is a conversation message. Print mode has no interactive renderer. The extension does not save the raw replies or thinking. It trusts Pi providers for inference, routing and necessary authentication, including credential refresh. It does not restrict unrelated host or provider traffic.

## Offline data and development

The detector uses only packaged data. No install hook, cache, telemetry, download or background update is needed. If local data cannot be verified, reinstall the package; no probes start. Update the plugin to update both the algorithm and reference set.

- `vendor/lmfpd-sdk/`: unmodified [lmfpd-sdk@0.4.0](https://www.npmjs.com/package/lmfpd-sdk/v/0.4.0) ESM entry with embedded WASM, public declarations from `types/sdk/ts/src/` and MIT license. Verify the npm tarball integrity and compare these files byte for byte on update. The vendored files are excluded from source formatting and linting.
- `data/dubias/`: [lmfpd-data@0.0.1797796594110](https://www.npmjs.com/package/lmfpd-data/v/0.0.1797796594110), MIT, 84 candidates in 16 families. Use its `bundle.json` as `unified_bank.json`, concatenate the listed chunks in order, zstd-decompress once and verify the binary SHA-256 against the manifest. Keep the license. After formatting the JSON, pin both file digests in `detector.ts` (LF for JSON). Verify the installed tarball with an empty cache and no external network access.

From a checkout after `npm install`:

```bash
pi -e ./pi-model-trace/index.ts
npm run check --workspace @indexyz/pi-model-trace
npm run test:e2e -- --package @indexyz/pi-model-trace
node --test scripts/e2e/pi/pi-model-trace.e2e.ts
```
