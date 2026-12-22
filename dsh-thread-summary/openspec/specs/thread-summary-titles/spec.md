# thread-summary-titles Specification

## Purpose

Define what a generated title is based on and how the user shapes or replaces it.

## Requirements

### Requirement: Titles come from the whole first prompt

The title model SHALL receive the complete first prompt when it fits the 16,384-byte request budget, and otherwise its beginning and end with a marker for the omitted middle. It SHALL be told to name the main task rather than shorten the first sentence.

#### Scenario: Request after a long introduction

- **WHEN** a first prompt opens with a greeting and pasted logs and ends with the request
- **THEN** the title model receives the request

#### Scenario: Reasoning model

- **WHEN** the title model reasons before it answers
- **THEN** it runs at its least reasoning effort with 4,096 output tokens

### Requirement: The user can shape titles

The `instructions` setting (up to 2,000 characters) SHALL be sent as title rules that override the default style, and `maxCharacters` (8 to 80, default 36) SHALL limit the title's length. The host's 80-byte limit still applies.

#### Scenario: Custom format

- **WHEN** `instructions` asks for a module prefix
- **THEN** the next title request carries that rule without a restart

### Requirement: The user can regenerate a title

The session menu SHALL offer an entry that writes a new title from the first prompt. It SHALL work for sessions the host has not loaded and while automatic titles are off, and SHALL replace a title the user typed. A failure SHALL leave the title unchanged and show the reason in the menu.

#### Scenario: Session from before a restart

- **WHEN** the user regenerates the title of a session the host has not loaded
- **THEN** the session gets a new title

#### Scenario: Model fails

- **WHEN** the title model returns an error
- **THEN** the title stays and the menu entry reports that it did not change
