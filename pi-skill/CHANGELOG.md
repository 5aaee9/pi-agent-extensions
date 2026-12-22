# Changelog

## 0.2.0

### Minor Changes

- Typing `$` now offers the skills you use most first. Prompts with `$name` or `/skill:name` count, and older uses count less. The counts are kept in `~/.pi/agent/pi-skill-usage.json`.

## 0.1.49

### Patch Changes

- Ignore $name inside fenced and inline code, so pasted shell or PHP no longer loads a skill named like a variable.

## 0.1.48

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.1.47

### Patch Changes

- Cache the skill index and autocomplete items per session, read referenced skill files in parallel with stat-validated caching, and skip redundant prompt and keystroke work when no skill token is present.

## 0.1.46

### Patch Changes

- Keep the cursor directly after the slash when completing a directory that starts with $ and no skill matches.

## 0.1.45

### Patch Changes

- Forward `outputPad` from `MessageRenderOptions` to `SkillInvocationMessageComponent` in the skill message renderer for Pi 1.9.0.

## 0.1.44

### Patch Changes

- A `$skill` typed while the model is answering now arrives together with your words, instead of taking a model turn of its own first.
- `$skill` now tells the model that a skill's references are relative to the skill's own directory, matching `/skill:name`. It previously named the agent directory, which pointed relative references at the wrong files.

## 0.1.43 - 2026-10-11

- Synchronize the package version with the provider packages for coordinated workspace releases.

## 0.1.42 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.41 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-autocompact` for coordinated workspace releases.

## 0.1.40 - 2026-10-04

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.39 - 2026-10-04

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.38 - 2026-10-04

- Synchronize the package version for coordinated workspace releases.

## 0.1.37 - 2026-10-03

- Synchronize the package version for coordinated workspace releases.

## 0.1.36 - 2026-10-02

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.35 - 2026-09-15

- Synchronize the package version with `@indexyz/pi-model-trace` for coordinated workspace releases.

## 0.1.34 - 2026-09-15

- Synchronize the package version with `@indexyz/pi-model-trace` for coordinated workspace releases.

## 0.1.33 - 2026-09-12

- Render each referenced `$skill` as its own native, collapsible `[skill] name` block instead of embedding full skill bodies in the displayed user prompt.

## 0.1.32 - 2026-09-12

- Autocomplete loaded skills when typing `$` at a token boundary: fuzzy name filtering, skill descriptions, `$$name` escape left alone.

## 0.1.31 - 2026-09-12

- Initial release: expand `$skill-name` tokens anywhere in the prompt into pi's `<skill>` block format.
