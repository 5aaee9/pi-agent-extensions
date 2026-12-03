## ADDED Requirements

### Requirement: Probe usage in the parent session

On Pi 1.8.0 and newer, each completed probe response with reported usage SHALL contribute its tokens and cost once to the originating session under the responding model. Only the final answer text of a successful probe SHALL feed fingerprint scoring.

#### Scenario: Probes target a different model

- **WHEN** the user traces a model other than the one serving the parent session
- **THEN** the session attributes the three probes' usage to the model that answered each probe

#### Scenario: Retried probe

- **WHEN** a probe reports usage and fails, then its retry reports usage and succeeds
- **THEN** both attempts contribute their actual usage and the retry supplies the answer for scoring

#### Scenario: Older supported host

- **WHEN** the user traces a model on a supported Pi version without extension usage accounting
- **THEN** the command returns its usual fingerprint report
