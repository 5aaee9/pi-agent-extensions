## ADDED Requirements

### Requirement: Validate accelerated conversation tiers

The extension SHALL accept `/toggle-fast`, `/toggle-ultrafast`, `--fast` and `--ultrafast` only for its discovered Codex Responses models advertising the requested ID (priority for Fast, ultrafast for Ultrafast). Rejection SHALL identify the requested tier, selection where available, and reason without changing preferences. Startup SHALL continue, using UI notifications or stderr without UI.

#### Scenario: Wrong route

- **WHEN** either mode is requested without a model, on a foreign provider even with Codex API, or on a non-Codex route including xAI
- **THEN** the extension explains that a Sub2API Codex model is required

#### Scenario: Missing tier

- **WHEN** a Codex model advertises only priority and the user requests Ultrafast by command or flag
- **THEN** the extension reports the missing tier and preserves any active Fast preference

#### Scenario: No capability evidence

- **WHEN** tier metadata is missing or contains no recognized IDs
- **THEN** both accelerated modes are rejected and missing metadata suggests /sub2api-refresh

## MODIFIED Requirements

### Requirement: Temporary independent mode switches

Existing toggle commands SHALL modify only the selected provider/model's in-memory state and SHALL NOT write configuration. Fast and Ultrafast SHALL select a single tier; toggling the active tier off SHALL select default. Daybreak SHALL independently switch between Blue and standard, selecting Blue on the first toggle from an unspecified state. Temporary preferences SHALL survive model switches within the loaded extension and disappear on reload. Unsupported provider/model/API combinations SHALL be rejected by the affected toggle without changing state.

#### Scenario: Fast coexists with Daybreak

- **WHEN** the user enables Fast and then Daybreak on an eligible Codex Responses model
- **THEN** requests contain `service_tier: "priority"` and `access_programs.cyber: "daybreak_blue"`
- **AND** the configuration file is unchanged

#### Scenario: Tier switches preserve Daybreak

- **WHEN** the user enables Ultrafast after Fast and Blue, on a supporting model
- **THEN** the tier becomes ultrafast and Blue stays enabled
- **AND** toggling Ultrafast again selects default without changing Blue

#### Scenario: Model switches and reload

- **WHEN** the user changes model A, switches to model B, then back to A
- **THEN** A retains its temporary modes and B has its own resolved modes
- **AND** reloading without saving restores saved preferences rather than A's temporary changes

### Requirement: Apply resolved preferences consistently

Generation requests and footer indicators SHALL use the selected model's resolved modes with accelerated tiers restricted to eligible Sub2API Codex models. Fast SHALL map to priority, Ultrafast to ultrafast, default to default; Blue and standard SHALL map to their existing cyber values while preserving other access-program fields. Ultrafast and Daybreak SHALL NOT be injected into Chat Completions; unsupported APIs/models SHALL receive no mode injection or active mode indicators. The existing native compaction tier precedence SHALL remain explicit command tier, configured compaction tier, then active conversation tier. Daybreak SHALL NOT be added to native compaction. These protocol guards SHALL NOT be presented as proof of upstream model/account eligibility.

#### Scenario: Compaction fallback

- **WHEN** the conversation has active Fast and Blue and no compaction tier override exists
- **THEN** native compaction uses priority without adding Daybreak
- **AND** an explicit or configured compaction tier takes precedence without changing conversation preferences

#### Scenario: Unsupported protocol

- **WHEN** provider defaults contain Ultrafast and Blue but the selected model uses Chat Completions
- **THEN** neither unsupported field nor its active footer indicator is applied

#### Scenario: Accurate examples

- **WHEN** documentation or tests illustrate Ultrafast
- **THEN** they use clearly synthetic protocol fixtures or a real model whose capability was verified against an authoritative source
- **AND** they do not claim GPT-5.5 supports Ultrafast

#### Scenario: Ineligible saved or temporary tier

- **WHEN** the resolved accelerated tier is unsupported, including after a manifest refresh
- **THEN** the extension omits it from conversation requests and inherited compaction, hides its indicator, and preserves saved and temporary preferences without substituting a lower tier
- **AND** Daybreak, explicit default and independent compaction overrides keep their existing rules

#### Scenario: Saved tier on selection

- **WHEN** the user starts without a tier flag or switches to a model with an unsupported saved accelerated tier
- **THEN** the extension explains the rejection on selection, not on every request

#### Scenario: Explicit Codex alias

- **WHEN** an explicitly configured Codex model with a vendor-prefixed ID advertises priority
- **THEN** Fast works for that exact ID, including save, footer and toggle-off, without broadening Daybreak eligibility

### Requirement: xAI entry request-mode eligibility

Explicit `api: "xai"` entries SHALL keep valid stored request-mode preferences inactive for every model ID. Their requests and footer SHALL receive no mode injection or active mode indicators. `/toggle-fast`, `/toggle-ultrafast`, `/toggle-daybreak`, and `/sub2api-save` SHALL reject an xAI selection without changing memory or disk.

#### Scenario: Stored preferences on an xAI model

- **WHEN** an xAI entry has valid provider or model request-mode preferences
- **THEN** those preferences remain stored but do not affect its requests or footer
- **AND** this behavior is unchanged when the model uses a relay alias

#### Scenario: Mode command while xAI is selected

- **WHEN** the user invokes a mode toggle or save command on an xAI model
- **THEN** the command explains that the selected entry is unsupported and leaves all entries’ preferences and configuration unchanged
