## ADDED Requirements

### Requirement: A configured model writes summaries

`piAutocompact.summaryModel` (`provider/model-id`) and `piAutocompact.summaryThinkingLevel` in user settings SHALL each apply to every compaction in the session, whoever starts it and whether or not a threshold is set. Without them the session's model and thinking level SHALL be used.

#### Scenario: Manual compaction with a summary model

- **WHEN** `summaryModel` is set and the user runs `/compact`
- **THEN** the summary request goes to that model
- **AND** the conversation keeps its own model

#### Scenario: The summary model fails

- **WHEN** the configured model is unknown or its request fails
- **THEN** the user gets a warning and the session's model writes the summary

## MODIFIED Requirements

### Requirement: Boundary summaries use the session's model options

Unless a summary model or summary thinking level is configured, a boundary summary request SHALL carry the same reasoning effort and output token limit as a native compaction's summary request for the same model and thinking level.

#### Scenario: Reasoning model at a thinking level

- **WHEN** autocompact summarizes at a boundary on a reasoning model with a thinking level set
- **THEN** the summary request carries the reasoning effort and the output token limit that a native compaction's summary request carries
