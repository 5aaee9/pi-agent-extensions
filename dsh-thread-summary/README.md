# @indexyz/dsh-thread-summary

Generates a concise session title from the whole first user prompt with a configurable summary model. You can add your own title rules, and regenerate the title of any session from its menu.

This release supports dsh `>=0.3.0-rc.2 <0.4.0-0` and is tested with `0.3.0-rc.4`.
The dsh CLI requires Node.js `^24.22.3 || >=26.13.1`. For dsh 0.2.x, install
`@indexyz/dsh-thread-summary@0.1.2`.

## Install

Install a published version into the profile you use:

```bash
dsh plugin --profile web add @indexyz/dsh-thread-summary
```

For this repository checkout, run from the repository root:

```bash
npm install
npm run build --workspace @indexyz/dsh-thread-summary
dsh plugin --profile web add ./dsh-thread-summary
```

Build output (`lib/` and `client.js`) is Git-ignored. The build above is required before a local `link:` install; `npm pack` builds and includes the output automatically.

Restart the Harness after installing or rebuilding the host half, and refresh the browser after rebuilding the client half. Settings edits themselves are live and need no restart. Releases use the tag `@indexyz/dsh-thread-summary@<version>`.

## Settings and behavior

Open **Settings → General → Summary model** (中文：**设置 → 通用设置 → 摘要模型**). Choose a Provider and Model, leave **Generate session titles** enabled, and save. The profile stores the settings under the `thread-summary` settings namespace:

| Setting                    | Key             | Default | Meaning                                                                          |
| -------------------------- | --------------- | ------- | -------------------------------------------------------------------------------- |
| Generate session titles    | `enabled`       | `true`  | Name each new session automatically                                              |
| Provider and Model         | `model`         | empty   | `provider/model-id` that writes titles; model IDs may contain `/`                |
| Title rules (optional)     | `instructions`  | empty   | Your own style or format, up to 2,000 characters                                 |
| Longest title (characters) | `maxCharacters` | `36`    | From 8 to 80. The host also cuts titles at 80 bytes, about 26 Chinese characters |

Title rules replace the default style where they conflict with it. For example: `Start with the module name and a colon, such as "auth: fix redirect"`, or `Always write titles in English`. The result is still one line of plain text without enclosing quotes or trailing punctuation.

### Regenerate a title

Right-click a session in the sidebar, or open its **…** menu, and choose **Regenerate title** (中文：**重新生成标题**). The plugin summarizes the first prompt again with the current model and rules. This also:

- replaces a title you typed yourself, because you asked for a new one;
- works while **Generate session titles** is off, as long as a model is chosen;
- works for older sessions that the Harness has not loaded since it started.

If generation fails, the title stays as it was. The menu entry says so, and hovering over it shows the reason.

### What the model sees

A new root session's first eligible human text starts one auxiliary request once the main request header is available. Its configured summary model is independent of the conversation model. The model receives the whole first message, not only its first sentence, and is told to name the main task even when it follows a greeting or pasted material. Regenerating uses the same first message. Creating an empty session does not call a model, and subsequent prompts do not automatically rename it.

The auxiliary call has these bounds:

- System instructions and JSON-framed user input together occupy at most 16,384 UTF-8 bytes. A longer prompt keeps its beginning and its end, with a marker for the omitted middle, and is cut only between complete characters.
- Generation has a 60-second deadline and a 4,096-token output budget, and uses the model's least reasoning effort. Reasoning counts as output, so a smaller budget would leave some reasoning models no room for the title. It sends no tools and does not change the main agent's history or instructions.
- Titles use the user's language and are limited to `maxCharacters` Unicode code points and 80 UTF-8 bytes. Controls, enclosing quotes, extra whitespace and trailing sentence punctuation are removed. Reasoning blocks never appear in the title.

Failed, timed-out, cancelled, incomplete, token-limited, tool-call or empty responses retain Harness's deterministic first-input fallback: the first five words of the prompt, cut at 40 bytes. This fallback extracts text; it does not call another model. A title that is just the opening words of your prompt therefore means that no model title was generated; choose **Regenerate title** to see why. The bundle replaces Harness's default model title provider because the host allows only one registered provider. Disabling this plugin's generation, or leaving its model unconfigured, therefore keeps deterministic titles. You can save the disabled setting without choosing a model.

The host persists successful titles using its standard `session/title` event, updates title projections, and preserves titles during replay. Manual renames cancel pending automatic work and cannot be overwritten by a late summary response.

The settings row reuses DSH's built-in `Button`, `Switch` and `Menu` components through the browser module table. It follows General settings typography and spacing, adapts to light/dark themes, and stacks the model fields in narrow containers. Selectors inherit the host's keyboard navigation, selected marks and focus return. Loading, read-only, remote failure and revision-conflict states are shown inline. A conflict reloads the current saved values for review before the next save. Existing configured routes remain visible even if temporarily absent from the model catalog.

## Development and verification

```bash
npm run check --workspace @indexyz/dsh-thread-summary
node dsh-thread-summary/test/smoke-release.ts dsh-thread-summary
```

Tests run the real pinned host: the title provider streams through the real `LlmRuntime` and `@deepseek-ai/dsh-llm-pi-ai` adapter from a locally started OpenAI-compatible endpoint (stream assembly, finish handling, deadlines, cancellation, Unicode bounds), next to the real Cordis/session/title/projection services. The settings row is driven in real Chromium against a `dsh web` server booted from the pinned host CLI over a throwaway profile, with the host's own `llm-pi-ai` adapter supplying the model catalog from that local endpoint; the browser tests need `npx playwright install chromium` once and a fresh `npm run build`, and fail rather than test stale artifacts. The release smoke script runs the same web plane against the packed and installed package after validating its manifest targets.

Real-model validation is separate: in the chosen web profile, save a summary model, send a first input in a new session, confirm the title changes, and repeat with a manual rename while generation is pending. The local endpoint does not certify a real provider's network access or behaviour.

The bounded prompt and title policy takes inspiration from [Codex's thread title implementation](https://github.com/openai/codex/blob/8d9f6466ff0294785d56f55b1fe363d132fe4133/codex-rs/tui/src/app/thread_title.rs). This plugin uses DSH's provider-neutral plain-text interface because rc.2 does not expose a structured-output schema in `GenerateOptions`.
