# Changelog

## 0.5.0

### Minor Changes

- Support DeepSeek Harness 0.4.x (`>=0.4.0-rc.1 <0.5.0-0`) and migrate client remote service keys to Cordis 4.3 `:` syntax (`remote:settings`, `remote:models`). For dsh 0.3.x, keep version 0.4.0.

## 0.4.0

### Minor Changes

- Accept percentages of the context window, such as 80%, in /autocompact, Settings, and the profile.

## 0.3.2

### Patch Changes

- Verify compatibility with DeepSeek Harness 0.3.0-rc.4.

## 0.3.1

### Patch Changes

- Stop repeated automatic compaction after the session makes no progress.

## 0.3.0

### Minor Changes

- Run /autocompact and select per-model thresholds from the new model catalog on dsh 0.3.x. Requires dsh 0.3.0-rc.2 or later in that line. For dsh 0.2.x, keep version 0.2.2.

## 0.2.2

### Patch Changes

- Rebuilt and retested against the dsh 0.2.2-alpha.2 host line, including its cordis 4.0.6-alpha.1 and schemastery 3.18.6-alpha.1 releases.

## 0.2.1

### Patch Changes

- Fix activation on dsh 0.2.1, where the preset registry no longer exports serviceForAgent. Preset compaction backends are resolved with agentPresets.serviceFor, which 0.2.0-rc.2 and 0.2.1-rc.2 both provide.

## 0.2.0

### Minor Changes

- Add a deployment-wide default threshold: set it in Settings → Autocompact and every model without its own threshold compacts early at that count, while per-model entries and /autocompact still take precedence. Leaving it empty keeps those models on the backend's own compaction.

## 0.1.1

### Patch Changes

- Declare the harness range this plugin is built against, so the plugin market refuses an install on an incompatible dsh rather than installing one that breaks.

## 0.1.0 - 2026-10-16

- Initial dsh port of `@indexyz/pi-autocompact`.
- Add session-only per-model `/autocompact` thresholds with optional read-only global defaults.
- Compact an explicit balanced surface range through `ctx.compaction.compactRegion` at `agent/pre-step`, preserving the backend's retained tail and never aborting the turn.
- Respect a backend whose automatic compaction is disabled and backends without region compaction.
- Add a Settings page that edits the persisted per-model thresholds through the Host settings service, fed by the live model catalog.
- Read the `settings` Remote namespace as its own injected Cordis service (`remote.settings`) and treat the model catalog as optional, so the page renders on every composition; give the section its own crash boundary so a failure is visible instead of an empty page.
- Declare `modelLimits` and `enabled` as `.volatile()` Config fields (and read them through their references), so the Host settings service lists the row and saved edits reach the running plugin without a restart.
- Rewrite the browser half as TypeScript (`src/client/index.tsx`) and build the committed `client.js` with tsdown/oxc, which supplies the module-loader wrapper and keeps React external.
- Split that browser half into focused modules under `src/client/` — contracts, services, state, limits, dictionary, styles, page, two views, crash boundary — with `index.tsx` left as the registration entry.
- Add a composer status entry (`conversation.composer.dock`, beside the session's turn/token/context readings) showing the current model's deployment default, the measured pressure, and the master switch, fed by the `modelSelection`/`contextPressure` projections and shared with the Settings page through one config store. It takes no seat in that row while no threshold applies to the current model.
- Render token counts in the composer status entry and the Settings rows in the `{value}K`/`{value}M` units the composer's own readings use, instead of comma-separated absolute numbers.
- Dress the composer status entry as one of the host's ambient pills: the host's data-outline icon artwork, the stats pill's padding, radius, tertiary colour, density-aware type size and 14px icon size, and no plugin name in the text — the icon identifies the entry and the tooltip explains it.
- Make that status entry a button that opens Settings on this plugin's section, by resolving the settings shell's store seat through the slot registry and invoking the shell's own `openSection` (its handle is pinned to the live instance, so the action reaches the store the panel renders from; a store declared any other way mints an instance the panel never sees, hence the capability check). The central panel this plugin registers under its own key stays as the fallback destination, and both paths are guarded.
