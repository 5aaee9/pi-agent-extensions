# ask-unanswered-questions Specification

## Purpose

Define what the agent learns when a question or a whole form ends without an answer.

## Requirements

### Requirement: Skip one question

The key in `keymaps.main.skipQuestion` (default `s`) SHALL mark the current question as skipped, clear its selected answer, keep its notes and move on. The result SHALL distinguish a skipped question from an unanswered one. Skipping again or answering SHALL take the skip back.

#### Scenario: Skip with a note

- **WHEN** the user adds a note to a question, skips it and submits
- **THEN** the agent is told that the user skipped the question, and gets the note

#### Scenario: Skipped question in an elaboration

- **WHEN** the user skips one question and requests elaboration on another
- **THEN** the agent is told which question was skipped, and it is not among the affected questions

### Requirement: Cancel with a reason

The key in `keymaps.main.cancelWithReason` (default `c`) SHALL open an editor whose text is sent to the agent when the user submits it, also for forms opened with a command. Closing the editor SHALL keep the text as a draft, and a plain cancel SHALL NOT send that draft.

#### Scenario: Reason submitted

- **WHEN** the user writes a reason and submits it
- **THEN** the form is cancelled and the agent gets the reason

#### Scenario: Reason put aside

- **WHEN** the user closes the reason editor and then cancels the form the plain way
- **THEN** the form is cancelled without a reason

### Requirement: Optional question timeout

With `behaviour.questionTimeoutSeconds` above 0, a form the tool opened SHALL close when nobody touches it for that long, and the agent SHALL be told to continue with its best judgment. The form SHALL count down during its last 60 seconds. Any key SHALL stop the countdown for good. The timeout SHALL be off by default, and SHALL NOT apply to a form with a `required` question or to a form the user opened.

#### Scenario: Nobody is there

- **WHEN** the timeout is set and no key is pressed
- **THEN** the agent continues with a result marked `cancelled` and `timedOut`

#### Scenario: Somebody is there

- **WHEN** any key is pressed before the timeout runs out
- **THEN** the form stays open until the user finishes it

#### Scenario: Required question

- **WHEN** the timeout is set and one question is `required`
- **THEN** the form waits without a countdown

### Requirement: The skip and reason keys are optional

An empty binding SHALL turn the action off. A keymap file without the action SHALL get the default key, unless the file already uses that key.

#### Scenario: Existing keymap uses the key

- **WHEN** a file without `main.skipQuestion` binds `s` to another action
- **THEN** that binding keeps working and the skip key is off
