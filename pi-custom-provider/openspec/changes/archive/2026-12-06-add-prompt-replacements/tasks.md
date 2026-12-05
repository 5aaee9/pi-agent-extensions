# Tasks

## 1. Configuration and replacement logic

- [x] 1.1 Add `PromptReplacement` to `types.ts`, implement `parsePromptReplacements` in `prompt-replacements.ts`, wire `promptReplacements ?? prompt_replacements` into `parseProvider` in `config.ts`, and verify with unit tests in `test/prompt-replacements.test.ts` covering omission, `[]`, `prompt_replacements`, unknown fields, and invalid value rejections without leaking `apiKey`/`token`.
- [x] 1.2 Implement `applyPromptReplacements` in `prompt-replacements.ts` for all four supported APIs (`openai-completions` with string and `cache_control` block arrays, `openai-responses`, `anthropic-messages` with block arrays and strings, and `ollama-chat`), and verify with unit tests covering wildcard matching, declaration order, `to: ""`, missing phrases, provider/model guards, non-mutation, untouched sibling/later messages, and unexpected payload shapes.

## 2. Extension wiring, documentation, and E2E verification

- [x] 2.1 Conditionally register `before_provider_request` in `index.ts` when at least one provider configures `promptReplacements`, add `prompt-replacements.ts` to `package.json` `files`, and verify with `npm run check --workspace @indexyz/pi-custom-provider`.
- [x] 2.2 Document `promptReplacements` in `pi-custom-provider/README.md` (and check whether the root `README.md` summary needs an update), including pattern rules, declaration order, supported APIs, and an example config, and verify the documented example parses cleanly in unit tests.
- [x] 2.3 Add `scripts/e2e/pi/pi-custom-provider-prompt-replacements.e2e.ts` exercising the installed tarball through the real `pi` bin across all four APIs (`openai-completions`, `openai-responses`, `anthropic-messages`, `ollama-chat`), observe it failing against a deliberate regression once, and verify `node --test "scripts/e2e/pi/pi-custom-provider*.e2e.ts"`, `npm run test:e2e -- --package @indexyz/pi-custom-provider`, `npm run test:e2e:pi`, `npx oxfmt --check pi-custom-provider .changeset scripts/e2e/pi`, `npx oxlint --deny-warnings pi-custom-provider`, and `npm run lint:tooling` all pass.

## 3. Release intent

- [x] 3.1 Record a `minor` release intent for `@indexyz/pi-custom-provider` via `npm run change -- --minor @indexyz/pi-custom-provider -m "..."` and verify formatting with `npx oxfmt --check pi-custom-provider .changeset`.

## Workflow follow-up

- Archive the change in `pi-custom-provider/` via `openspec archive`, syncing `prompt-replacements` into `pi-custom-provider/openspec/specs/`.
- Verify the final checks and commit with `feat(custom-provider): ...` (and check `npm run release:gate -- --base origin/main --head HEAD` once committed).
