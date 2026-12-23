# Spec Delta

## ADDED Requirements

### Requirement: A provider can leave compaction to Pi

A provider entry SHALL accept `native_compaction` as `true`, `false`, or `null`; `true`, `null`, and an omitted field SHALL keep native compaction. With `false`, a compaction Pi starts on that provider's Codex models in a session without a native checkpoint SHALL be Pi's own textual compaction, and the extension SHALL send no native compaction request for it. Conversation requests SHALL stay on the Codex transport.

#### Scenario: Manual compaction on an opted-out provider

- **WHEN** a provider sets `native_compaction` to `false` and `/compact FOCUS-GUIDANCE` runs on one of its Codex models in a session without a native checkpoint
- **THEN** Pi sends its summary request, carrying `FOCUS-GUIDANCE`, to the same model, and no request ends with `compaction_trigger`
- **AND** the next turn carries that summary, and no notice says custom instructions are ignored

#### Scenario: Automatic compaction on an opted-out provider

- **WHEN** such a session crosses Pi's compaction threshold, or a turn overflows the context window
- **THEN** Pi compacts with its textual summary, and no request ends with `compaction_trigger`

#### Scenario: Another provider keeps native compaction

- **WHEN** one provider sets `native_compaction` to `false` and another omits it
- **THEN** a session on a Codex model of the second provider still compacts natively

#### Scenario: A value that is not a boolean

- **WHEN** an entry sets `native_compaction` to the string `"false"`
- **THEN** configuration loading fails with an error that names the provider and the field

### Requirement: Opting out keeps a session's native checkpoint

When a provider sets `native_compaction` to `false` and a session's latest compaction is a native checkpoint, the session SHALL behave as it does without the setting: turns replay the checkpoint, and a later compaction carries it forward natively or is cancelled. Pi's textual compaction SHALL NOT run on such a session, because it would summarize the checkpoint's local marker instead of the history the checkpoint holds.

#### Scenario: A provider opts out after a native compaction

- **WHEN** a session compacts natively, its provider then sets `native_compaction` to `false`, and Pi resumes the session, runs a turn, and compacts
- **THEN** the turn replays the checkpoint, and the compaction is a native request that carries the checkpoint forward
- **AND** Pi sends no summary request

### Requirement: The one-off command compacts natively on an opted-out provider

`/openai-compress` SHALL compact natively on a provider that sets `native_compaction` to `false`, because the user asked for native compaction by name.

#### Scenario: Running the command on an opted-out provider

- **WHEN** `/openai-compress` runs in a session without a native checkpoint on a provider that sets `native_compaction` to `false`
- **THEN** the extension sends a native compaction request and stores its checkpoint, and Pi sends no summary request

## MODIFIED Requirements

### Requirement: Native compaction sends no custom guidance

A native compaction request MUST NOT carry custom compaction instructions in any field or `input` item, matching Codex's remote compaction. When Pi requests compaction with non-blank custom instructions from the user or another extension in a session that compacts natively, the extension MUST still compact natively without them, and MUST notify the user that native compaction ignores custom instructions. Blank custom instructions and `/openai-compress` MUST NOT produce that notice.

#### Scenario: Compaction with custom instructions

- **WHEN** Pi compacts with custom instructions `FOCUS-GUIDANCE` on a relay Codex model whose provider keeps native compaction
- **THEN** native compaction runs, the compaction request ends with the conversation followed by `compaction_trigger`, and no part of it contains `FOCUS-GUIDANCE`
- **AND** the user sees a notice that native compaction ignores custom instructions

#### Scenario: Blank custom instructions

- **WHEN** Pi compacts with custom instructions that are only whitespace on such a model
- **THEN** native compaction runs and no notice is shown

#### Scenario: The one-off command

- **WHEN** `/openai-compress` runs
- **THEN** no notice about custom instructions is shown
