# retry-readout Specification

## Purpose

Show, for the current session in the Web client, how many retries are happening now and let the
user open a dialog listing why each past retry happened, derived from durable session records.

## Requirements

### Requirement: Retry state projection

The Host SHALL derive a per-session retry view from durable session events (`llm/retry`,
`llm/retry-started`, `step/end`, `turn/end`, `assistant/message`) and expose it to the Web client
as a session projection. The view SHALL carry the current retry number and bound while a retry
is scheduled or in flight, and the ordered list of retry entries for the session with each
entry's retry number, delay, failure code, failure message, timestamp and outcome.

#### Scenario: Live count during a retry

- **WHEN** a session has a scheduled `llm/retry` with `retry = 2`, `maxRetries = 5` and no `llm/retry-started` yet
- **THEN** the view reports active = true, current retry 2 of 5, and a pending entry for retry 2

#### Scenario: Count while the retried request runs

- **WHEN** `llm/retry-started` for retry 2 has been written and the turn is still open
- **THEN** the view still reports active = true, current retry 2 of 5, and the entry's outcome as started

#### Scenario: Idle after a successful retry

- **WHEN** the retried request completes with an assistant message and the step closes
- **THEN** the view reports active = false and the entry is retained in the session history as succeeded

#### Scenario: History survives reload

- **WHEN** the page is reloaded or the session is resumed
- **THEN** the view is rebuilt from the durable session log with the same entries and reasons

#### Scenario: No retry history

- **WHEN** the session has no `llm/retry` events
- **THEN** the view reports no active retry and an empty entry list

### Requirement: Composer retry pill

The Web client SHALL register an entry in `conversation.composer.dock` that shows the live retry
count while a retry is active (`重试 2/5` / `Retry 2/5`, localized), and a compact history total
(`已重试 2` / `Retried 2`) when inactive but the session has retry history; it SHALL render
nothing when the session has no retry history and no active retry.

#### Scenario: Active retry shows the count

- **WHEN** the current session has an active retry numbered 2 of 5
- **THEN** the composer dock shows a pill with the retrying icon and the localized `Retry 2/5` label

#### Scenario: Idle with history shows the total

- **WHEN** the current session has two past retries and none is active
- **THEN** the dock shows a quiet pill with the localized `Retried 2` label

#### Scenario: No retries shows nothing

- **WHEN** the session has never retried and none is active
- **THEN** the plugin contributes no visible pill to the dock

#### Scenario: Pill is accessible

- **WHEN** the pill is rendered
- **THEN** it is a button with `aria-haspopup="dialog"` and `aria-expanded` reflecting the dialog, and its accessible name includes the count

### Requirement: Retry history dialog

Clicking the pill SHALL open a dialog anchored to it that lists the session's retries newest
first, each row showing the retry number, the failure code, the failure message, the scheduled
delay and the time; rows still waiting show a live countdown. The dialog SHALL close on Escape,
outside click, or a second click on the pill, and SHALL render above the composer.

#### Scenario: Dialog lists retries with reasons

- **WHEN** the user clicks the pill after two retries with failures `PI_AI_ERROR` and `RATE_LIMIT`
- **THEN** the dialog shows two rows, newest first, each with its code, message and delay

#### Scenario: Active row counts down

- **WHEN** a retry with `delayMs = 3000` is waiting
- **THEN** its row shows a decreasing whole-second countdown until the wait ends

#### Scenario: Dialog closes

- **WHEN** the dialog is open and the user presses Escape, clicks outside the panel and pill, or clicks the pill again
- **THEN** the dialog closes and focus stays usable in the composer

#### Scenario: Empty history in dialog

- **WHEN** the dialog is open for a session with no recorded retries
- **THEN** it shows a localized empty-state line instead of an empty list

### Requirement: Theme and locale

The pill and dialog SHALL use only host theme tokens (`--dsw-alias-*` and documented surface
tokens with fallbacks) and client-locale strings; they SHALL NOT hard-code colors or visible
text outside the locale dictionaries.

#### Scenario: Theme follows the host

- **WHEN** the host switches between light and dark appearance
- **THEN** the pill and dialog colors change with the host tokens without plugin-specific theme state
