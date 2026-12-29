# Changelog

## 0.4.0

### Minor Changes

- Support DeepSeek Harness 0.4.x (`>=0.4.0-rc.1 <0.5.0-0`), migrate client remote service keys to Cordis 4.3 `:` syntax (`remote:settings`, `remote:models`), and declare `MessageSourceMap` on `@deepseek-ai/dsh-llm/types`. For dsh 0.3.x, keep version 0.3.0.

## 0.3.0

### Minor Changes

- Title sessions from the whole first prompt, regenerate a title from the session menu, and set your own title rules and length. Titles get a larger output budget and the least reasoning effort, so reasoning models are less likely to run out before writing one.

## 0.2.1

### Patch Changes

- Verify compatibility with DeepSeek Harness 0.3.0-rc.4.

## 0.2.0

### Minor Changes

- Choose a summary model from the new catalog and generate session titles on dsh 0.3.x. Requires dsh 0.3.0-rc.2 or later in that line. For dsh 0.2.x, keep version 0.1.2.

## 0.1.2

### Patch Changes

- Rebuilt and retested against the dsh 0.2.2-alpha.2 host line, where the session title service also uses the agents service.

## 0.1.1

### Patch Changes

- Release the complete session-title plugin with configurable summary models, native DSH settings controls, bounded generation, deterministic fallback and manual-rename protection. Verify the installed package and browser module for the GitHub Actions release.

## 0.1.0

- Generate concise session titles from the first user message with a separately configurable summary model.
- Configure the provider, model and automatic-title switch in General settings using native DSH controls, light/dark themes and responsive layout.
- Bound prompts and Unicode-safe titles, enforce a 60-second deadline, and retain deterministic fallback and manual renames when generation fails or is cancelled.
- Handle loading, read-only settings, save errors and revision conflicts; verify the packaged browser module and host title lifecycle.
