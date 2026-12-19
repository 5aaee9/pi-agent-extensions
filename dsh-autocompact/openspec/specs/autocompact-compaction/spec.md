# autocompact-compaction Specification

## Purpose

Describe how automatic pressure compaction stops retrying when the mounted backend cannot make further progress on the current model-visible surface.

## Requirements

### Requirement: Pressure compaction stops after no progress

The plugin SHALL block pressure compaction for the same route, threshold, and unchanged model-visible surface after a failed backend call, an unchanged successful call, or no safe range. New model-visible content or a changed route or threshold SHALL make another attempt eligible.

#### Scenario: The summary fails without repeating

- **WHEN** `compactRegion` rejects
- **THEN** the context is left intact, the failure is logged once for that session, and the same surface is not submitted again
- **AND** new model-visible content makes a later attempt eligible

#### Scenario: A successful compaction remains above the threshold

- **WHEN** a successful compaction changes the surface but pressure remains above the threshold
- **THEN** the plugin may make another bounded attempt at the same boundary
- **AND** it remeasures after each successful attempt and stops when pressure reaches the threshold or an attempt makes no progress

#### Scenario: The same warning does not repeat

- **WHEN** a reported condition occurs on several steps
- **THEN** only the first occurrence is logged
