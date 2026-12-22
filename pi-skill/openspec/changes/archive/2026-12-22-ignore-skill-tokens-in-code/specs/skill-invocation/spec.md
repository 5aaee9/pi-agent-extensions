## ADDED Requirements

### Requirement: A token inside Markdown code does not invoke a skill

A `$name` inside a fenced code block or an inline code span SHALL NOT invoke a skill, and the prompt SHALL reach the model exactly as written. Indented text without a fence is prose.

#### Scenario: Pasted shell code

- **WHEN** a prompt contains `$known` only inside a fenced block or backticks and a skill `known` is loaded
- **THEN** the request carries no skill block

#### Scenario: Token next to code

- **WHEN** a prompt contains `$known` both in code and in prose
- **THEN** the skill block is sent once
