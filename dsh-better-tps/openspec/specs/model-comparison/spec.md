# model-comparison Specification

## Purpose

Define how models are compared over all sessions, and which requests count.

## Requirements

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

### Requirement: Ranking

Settings SHALL have a Model speed page that ranks models by median TPS, fastest first, or by median TTFT, shortest first. Each row SHALL show the median, the range from the 10th to the 90th percentile, the median of the other figure and the number of requests.

#### Scenario: Switch to first token

- **WHEN** the faster model answers later and the user chooses "First token"
- **THEN** the slower model that answers sooner comes first

### Requirement: Models that cannot be ranked

A model with fewer than ten requests that have the chosen figure SHALL be listed below the ranking with the reason: replies arriving in bursts, or how many requests it has.

#### Scenario: Burst delivery

- **WHEN** every reply of a model arrived in one piece
- **THEN** it is not ranked by speed, its row says that the speed cannot be measured, and it is ranked by TTFT

### Requirement: Details of a model

A row SHALL expand to the chosen figure's median per day, the median thinking and answer speed, the usual range of the other figure, pauses per ten requests, and the time of the last request. Pointing at the chart SHALL name the day and value there; otherwise it names the latest.

#### Scenario: Pointing at yesterday

- **WHEN** the user points at yesterday's place in the chart
- **THEN** the date and median of yesterday are shown

### Requirement: Page states

The page SHALL say so when there are no requests in the period. When the records cannot be read it SHALL say so and offer a retry. It SHALL fit a window 390 px wide without horizontal overflow.

#### Scenario: Connection lost

- **WHEN** the request for the comparison fails and the user retries with the connection back
- **THEN** the ranking appears
