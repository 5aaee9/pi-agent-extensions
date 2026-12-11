## ADDED Requirements

### Requirement: Codex service tier metadata

Discovery SHALL retain recognized Codex manifest service_tiers[].id values (priority and ultrafast) per provider and exact model ID through cache writes, reads and refreshes. Auto-routed Codex models SHALL request manifest enrichment even with complete inventory limits. Missing, empty or malformed metadata SHALL grant no unsupported capability and SHALL NOT prevent ordinary model use.

#### Scenario: Auto-routed model

- **WHEN** a mixed relay lists a Codex model with complete limits and reasoning levels
- **THEN** its exact manifest entry supplies tiers without inheriting any from a related model or a different provider
- **AND** a failed enrichment still leaves inventory models available without accelerated tiers

#### Scenario: Cached model

- **WHEN** a matching cache is reused including offline
- **THEN** only its stored recognized tiers are available and older caches without tier data grant none

#### Scenario: Changed capabilities

- **WHEN** a successful refresh removes an advertised tier
- **THEN** subsequent checks use the new list without a reload
