# Spec Delta

## MODIFIED Requirements

### Requirement: xAI session behavior

The xAI entry SHALL support Pi’s ordinary textual compaction through its selected model. Omitted/null `compress_model`, `compress_service_tier`, and `native_compaction` SHALL be accepted and non-null values rejected. `/openai-compress` SHALL reject an xAI selection without state changes or generation requests. The footer SHALL show entry-local usage and no Persistent indicator.

#### Scenario: Session switches to xAI

- **WHEN** the user switches from another provider with temporary settings to an xAI model
- **THEN** xAI retains its discovered effort controls and entry-local usage
- **AND** `/compact` uses ordinary textual summarization while unsupported commands leave all provider preferences unchanged
