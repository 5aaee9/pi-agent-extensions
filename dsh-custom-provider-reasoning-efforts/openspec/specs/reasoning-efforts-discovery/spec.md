# reasoning-efforts-discovery Specification

## Purpose

Keep the running dsh model picker up to date when users add models to their profile after startup.

## Requirements

### Requirement: New models receive capabilities during the session

With automatic application enabled, the plugin SHALL process newly added route and model ID pairs in the configured namespace after a committed save. It SHALL apply explicit declarations and use the existing discovery rules for eligible routes, including Codex fallback, vision and missing metadata. Explicit plugin declarations take precedence. Saving SHALL complete independently of network requests.

#### Scenario: A model joins an existing provider

- **WHEN** a user adds a model and the gateway advertises low and high
- **THEN** the running picker offers both levels for that model without a restart or command and the existing models remain unchanged

#### Scenario: A provider and its key are saved together

- **WHEN** the first model is saved and dsh commits its credential immediately afterward
- **THEN** discovery uses the saved credential even if the first probe ran too early

#### Scenario: No levels are advertised

- **WHEN** the listing and any applicable fallback provide no levels and the plugin has no explicit declaration
- **THEN** the plugin leaves the model's reasoning field untouched

### Requirement: Live updates respect the existing controls

The plugin SHALL honor the namespace, writable state, automatic application and discovery settings. Explicit declarations SHALL remain available independently of endpoint discovery. Manual commands SHALL retain their current scope.

#### Scenario: Automatic writes disabled

- **WHEN** a model is added with `applyOnLoad: false` or a read-only profile
- **THEN** no automatic probe or write occurs

#### Scenario: Automatic discovery disabled or route excluded

- **WHEN** a new model has an explicit declaration and `discover: false` or the route is outside `discoverRoutes`
- **THEN** the declaration is applied without contacting the endpoint

### Requirement: Background processing is bounded and safe across edits

The plugin SHALL combine closely spaced additions, probe only affected eligible routes, and retain additions made during a pass. It SHALL ignore unrelated changes and its own capability writes. Failed probes SHALL leave later additions eligible. Results for removed or replaced targets and work pending at disposal MUST NOT produce stale writes.

#### Scenario: Multiple additions

- **WHEN** two models are added to one route before processing starts and another is added during discovery
- **THEN** the first two share one listing request and the remaining addition is processed afterward

#### Scenario: No new model IDs

- **WHEN** the plugin writes fields, a user reorders models, runs `/reasoning-efforts clear`, or edits an unrelated namespace
- **THEN** the change alone causes no additional probe or automatic write

#### Scenario: Target disappears or changes while a request is pending

- **WHEN** the user removes the model, switches its endpoint, or unloads the plugin before the reply arrives
- **THEN** the old reply cannot change the profile or recreate the model

#### Scenario: An endpoint fails

- **WHEN** an endpoint fails during automatic discovery
- **THEN** the plugin logs the failure, applies independent declarations, and handles subsequent additions
