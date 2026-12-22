# autocompact-thresholds Specification

## Purpose

Define the values a compaction threshold accepts and how they apply to different models.

## Requirements

### Requirement: Thresholds accept tokens or a percentage

Every threshold, in the command, Settings, the composer and the profile, SHALL accept a token count or a percentage above 0% and below 100%. A percentage SHALL resolve against the context window of the model in use, rounded down to whole tokens.

#### Scenario: One default for two models

- **WHEN** the default threshold is `80%` and the session switches from a 1,000,000-token model to a 200,000-token model
- **THEN** compaction starts above 800,000 tokens on the first and above 160,000 on the second

#### Scenario: Invalid percentage

- **WHEN** the user enters `0%` or `100%`
- **THEN** the value is refused and the previous threshold stays
