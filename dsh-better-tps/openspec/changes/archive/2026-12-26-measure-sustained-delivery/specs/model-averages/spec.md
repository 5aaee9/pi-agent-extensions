# Spec Delta

## MODIFIED Requirements

### Requirement: Averages per serving model

The system SHALL keep, per provider and model of a session, an average sustained TPS, an average fallback throughput and an average TTFT. A completed request SHALL add its TPS when positive, otherwise its fallback throughput when positive, and its TTFT when positive. A request without a sustained rate SHALL NOT add to the TPS average, and its throughput SHALL add only to the fallback throughput average.

#### Scenario: Two models

- **WHEN** a session used one model at 50 tokens per second and another at 20
- **THEN** each model's average reflects only its own requests

#### Scenario: Request too short to rate

- **WHEN** a request has a TTFT but neither TPS nor throughput
- **THEN** only the TTFT average changes

#### Scenario: Unrated reply with throughput fallback

- **WHEN** a completed non-burst request has no sustained TPS but a throughput of 167 tokens per second
- **THEN** the throughput average includes 167 and the TPS average is unchanged

#### Scenario: Streamed request after throughput-only replies

- **WHEN** a model has a throughput average and then streams a request with a sustained rate
- **THEN** the TPS average exists and the readout shows it instead of the throughput fallback
