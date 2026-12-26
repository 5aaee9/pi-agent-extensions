# Spec Delta

## MODIFIED Requirements

### Requirement: Requests that count

The comparison SHALL cover the completed requests in the stored records of every session that started within the chosen period: the last 7 or 30 calendar days in the browser's time zone, today included, or all time. Interrupted requests SHALL be left out. Requests SHALL be grouped by provider and model. Speed figures (TPS, output speed and thinking speed) SHALL use only records marked with the sustained basis; unmarked legacy records SHALL still count toward requests, TTFT and stalls but SHALL NOT rank or inform a speed figure.

#### Scenario: Two sessions

- **WHEN** a model has 20 requests in each of two sessions
- **THEN** it has one row with 40 requests

#### Scenario: Two providers

- **WHEN** the same model was used through two providers
- **THEN** each provider has its own row

#### Scenario: Legacy records

- **WHEN** a model has stored requests with old speed figures and no sustained marker, and one marked sustained request with a TPS
- **THEN** its request and TTFT counts include every completed request, its TPS median uses only the marked request, and the unmarked speed figures are ignored

#### Scenario: Burst and fallback records

- **WHEN** a model's stored records are all bursts or unrated replies with fallback throughput
- **THEN** it is not ranked by speed and its row says that speed cannot be measured or that too few requests have the figure
