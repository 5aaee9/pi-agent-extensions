# retry-settings Specification

## Purpose

Give the Web client a Settings section that summarizes this session's retry behavior and edits
the persisted retry policy, so users can inspect or tune retries without editing YAML.

## Requirements

### Requirement: Settings section and icon

The Web client SHALL register a Settings section under the id `retry` with a localized label
("Retry" / "重试") in `settings.section` (ordered after the host's own pages like `dsh-better-tps`
does), and SHALL register its icon in `settings.section.icon` under the same id.

#### Scenario: Section appears in Settings navigation

- **WHEN** the user opens Settings
- **THEN** a "Retry" / "重试" entry with its icon appears in the section list and selecting it opens the Retry page

#### Scenario: Crashing page stays contained

- **WHEN** rendering the Retry page throws
- **THEN** an error boundary shows the failure in place and the Settings shell keeps working

### Requirement: Session retry overview

The Retry page SHALL read the current session's retry view and show: total retries in this
session, the number of distinct turns with retries, the most recent failure code and message,
and a simple bar chart of retries per day; when there are no retries it SHALL show an empty
state.

#### Scenario: Overview with retries

- **WHEN** the session has five retries over two turns, the latest a `PI_AI_ERROR`
- **THEN** the page shows the total, the turn count, the latest reason with its code, and a per-day bar chart

#### Scenario: Empty overview

- **WHEN** the session has no retries
- **THEN** the page shows a localized empty-state line and still renders the policy editor below

### Requirement: Policy editor

The Retry page SHALL render a form for the policy fields `enabled`, `maxRetries`,
`maxElapsedMs`, `initialDelayMs`, `multiplier`, `maxDelayMs`, `jitterRatio` and
`retryableCodes`, load them from the Host settings service, validate the same rules as plugin
load, and write changes to the bundle row's volatile fields; the form SHALL show a pending state
while saving, re-read on conflict, and render read-only when the profile is not writable.

#### Scenario: Edit and save a parameter

- **WHEN** the user changes `maxRetries` from 5 to 8 and saves
- **THEN** the Host settings service receives an update for that field, and the next retry in any session uses the new value

#### Scenario: Invalid value blocked before write

- **WHEN** the user enters `initialDelayMs` greater than `maxDelayMs`
- **THEN** the form shows a validation error naming the fields and does not send the update

#### Scenario: Read-only profile

- **WHEN** the Host settings service reports the profile as not writable
- **THEN** the fields are disabled and a short read-only note is shown

#### Scenario: Conflict recovery

- **WHEN** a write fails with `settings/conflict`
- **THEN** the form re-reads the namespace view and presents the fresh values with a retry-able notice

### Requirement: Settings reachable from the pill

Where the settings shell exposes its live store with an `openSection` action, clicking the
dialog's entry (the same "Compare all models" pattern used by `dsh-better-tps`) SHALL close the
dialog and open the Retry Settings section; when that action is unavailable the entry is
omitted.

#### Scenario: Open settings from the dialog

- **WHEN** the user clicks the dialog link
- **THEN** the dialog closes and Settings opens on the Retry section

#### Scenario: No settings link in a bare composition

- **WHEN** no settings shell store is reachable
- **THEN** the dialog renders without the link and the pill and dialog still work
