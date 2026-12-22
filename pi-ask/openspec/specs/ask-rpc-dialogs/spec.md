# ask-rpc-dialogs Specification

## Purpose

Ask the user in hosts that show Pi's dialogs instead of a terminal, such as editors.

## Requirements

### Requirement: Ask through dialogs in RPC mode

In RPC mode the tool SHALL ask each question in turn through Pi's dialogs and return the same result format as the terminal form. Each question SHALL offer its options, a typed answer, skipping, and cancelling with a reason. Closing the question's dialog SHALL cancel the form.

#### Scenario: Several questions

- **WHEN** the client picks an option, types an answer, and skips the third question
- **THEN** the agent gets the option, the text and the skip

#### Scenario: Multi-select question

- **WHEN** the client picks two options and then the "Done" entry
- **THEN** the agent gets both options

#### Scenario: Turn aborted

- **WHEN** the turn is aborted while a dialog is open
- **THEN** the session settles without waiting for the client

### Requirement: No question without a UI

In print and JSON mode the tool SHALL return a cancelled result that lists the questions.

#### Scenario: JSON mode

- **WHEN** the tool runs in JSON mode
- **THEN** the result is cancelled and names every question and option
