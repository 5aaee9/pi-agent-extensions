# model-averages Specification

## Purpose

Define which requests feed the per-model averages of a session and how the averages survive reloads and restarts.

## Requirements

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

### Requirement: Interrupted and failed requests

Requests the user interrupted and attempts that failed SHALL NOT change any average or calibration ratio.

#### Scenario: Stop button

- **WHEN** the user stops a request after 3 s of streaming
- **THEN** the model's averages are unchanged

### Requirement: Smoothing

The first ten samples of an average SHALL form their arithmetic mean. Each later sample SHALL be limited to between one third of and three times the current average and then moved in with weight 0.1.

#### Scenario: Outlier

- **WHEN** a TTFT average is 1.0 s after 20 samples and the next TTFT is 30 s
- **THEN** the average becomes 1.2 s

### Requirement: Averages come from the session log

Averages and calibration ratios SHALL be derived from the durable session log. They SHALL be identical after a page reload, a Host restart, history paging and context compaction. The plugin SHALL NOT write events to the session.

#### Scenario: Session recorded before installation

- **WHEN** the user opens a session that ran before the plugin was installed
- **THEN** its models have averages computed from the recorded requests

#### Scenario: Host restart

- **WHEN** the Host restarts and the session is opened again
- **THEN** the averages are the same as before

### Requirement: Malformed records are contained

A recorded request whose stream or usage cannot be interpreted SHALL be skipped, and later requests SHALL still be measured.

#### Scenario: Unusable usage record

- **WHEN** one recorded message carries a usage value that is not an object
- **THEN** the averages of the requests after it are still updated
