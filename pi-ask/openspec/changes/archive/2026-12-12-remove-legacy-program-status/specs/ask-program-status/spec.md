# Spec Delta

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Write the root status record on older hosts

**Reason**: The Pi 1.4.0 fallback is retired.
**Migration**: Use Pi 1.5.0 or newer for native blocked status. No configuration changes are needed.
