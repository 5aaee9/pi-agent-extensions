# Spec Delta

## MODIFIED Requirements

### Requirement: Effective Pi model overrides preserve native compaction

Native compaction MUST exclude newly serialized transcript prompt updates even when the effective conversation model supports mid-conversation system messages. For a Codex model that supports mid-conversation reasoning effort, a replayed request MUST carry the opaque checkpoint and preserve the initial request effort and the effective effort throughout the conversation that follows the checkpoint. This applies to both newly written and previously saved valid checkpoints.

#### Scenario: Mid-conversation system messages

- **WHEN** a Pi model override enables `supportsMidConvoSystemMessages`, a tool is removed after a checkpoint, and another turn is compacted
- **THEN** the request starts with the current system prompt and neither the newly serialized body nor the new window adds an old prompt update
- **AND** the intervening turn replays the opaque checkpoint

#### Scenario: Mid-conversation effort

- **WHEN** a Pi model override enables `supportsMidConvoEffort`, the checkpoint's retained conversation began at low effort and the next turn requests high effort
- **THEN** the request replays the opaque checkpoint, starts with low request-level effort and applies the high effort change to the next turn

#### Scenario: Consecutive turns with the same effort

- **WHEN** a session holds a native checkpoint from turns at high effort and resumes at high effort
- **THEN** the request replays the saved opaque checkpoint and runs the next turn with high request-level effort without a duplicate effort change

#### Scenario: A change inside the retained history remains effective

- **WHEN** the history Pi retains across compaction contains low-effort and subsequent high-effort assistant turns, and a new turn continues at high effort
- **THEN** the request carries the opaque checkpoint and the new turn still runs at high effort even when Pi coalesces a repeated high setting
- **AND** if a later turn selects another effort, that change takes effect in its original order after the checkpoint
