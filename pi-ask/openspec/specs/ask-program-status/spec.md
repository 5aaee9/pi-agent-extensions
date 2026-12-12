# ask-program-status Specification

## Purpose

Asks Pi to report a waiting question through native program status (OSC 7501) while an ask form is open. Also defines which notification channels pi-ask still emits.

## Requirements

### Requirement: Report an open ask form through Pi's built-in status

The extension SHALL ask Pi to report the visible form as blocked with kind question and a single-line message naming the first question. Only Pi SHALL report and restore program status. The extension SHALL NOT emit OSC 7501 directly, even if the host ignores the native option. Program status SHALL remain independent of notification settings.

#### Scenario: Question waiting on Pi 1.5.0

- **WHEN** an interactive form opens and redraws with reporting enabled and notifications disabled
- **THEN** Pi reports a single blocked question with the message "Question waiting: <label or prompt>" while the form is visible

#### Scenario: Form closed on Pi 1.5.0

- **WHEN** the user submits, cancels or dismisses the form
- **THEN** Pi resumes control of status, including working when the agent continues

#### Scenario: Reporting disabled

- **WHEN** PI_PROGRAM_STATUS=0 on the pinned host
- **THEN** no program status records reach the terminal while opening or closing the form

#### Scenario: Native reporting unavailable

- **WHEN** the host ignores the blocked option
- **THEN** the extension provides no fallback and does not restrict installation through narrower host peer ranges

### Requirement: Retire the osc7501 notification channel

New configurations SHALL default to the `bell` notification channel only. In an existing configuration, an `osc7501` channel entry SHALL be ignored without marking the configuration invalid and without rewriting the file. Program status reporting does not depend on notification settings.

#### Scenario: Existing configuration lists osc7501

- **WHEN** `pi-ask.json` lists `["bell", "osc7501"]` as notification channels
- **THEN** the extension loads it without an invalid-configuration notice, emits only the bell as a notification, and leaves the file unchanged

#### Scenario: osc7501 was the only channel

- **WHEN** `pi-ask.json` lists only `["osc7501"]`
- **THEN** the extension falls back to the default `["bell"]` channels

#### Scenario: New configuration

- **WHEN** pi-ask creates a default `pi-ask.json`
- **THEN** the notification channels are `["bell"]`
