# Spec Delta

## MODIFIED Requirements

### Requirement: Other failures reach Pi unchanged

The handler SHALL leave every other error message unchanged, so a permanent failure is not retried and a context overflow still runs Pi's compaction recovery.

#### Scenario: Permanent failure

- **WHEN** a relay stream sends `response.failed` with an error Pi does not classify as transient
- **THEN** the turn ends after one attempt

#### Scenario: Context overflow

- **WHEN** a relay stream reports that the input exceeds the context window on a provider that keeps native compaction
- **THEN** Pi compacts through native compaction and retries the turn with the checkpoint replayed
