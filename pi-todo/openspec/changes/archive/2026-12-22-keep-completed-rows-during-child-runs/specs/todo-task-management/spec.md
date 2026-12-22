## ADDED Requirements

### Requirement: Completed rows stay until the foreground session's next run

The panel SHALL hide completed rows it has shown when the session it displays starts its next run. A run of any other session SHALL NOT hide them.

#### Scenario: A child session runs

- **WHEN** a child session starts a run while the panel shows a completed task of the main session
- **THEN** the completed task stays in the panel

#### Scenario: The main session runs again

- **WHEN** the main session starts its next run
- **THEN** the completed task is hidden and unfinished tasks stay
