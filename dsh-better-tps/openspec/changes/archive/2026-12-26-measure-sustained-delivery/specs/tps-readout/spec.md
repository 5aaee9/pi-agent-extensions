# Spec Delta

## MODIFIED Requirements

### Requirement: Burst marker

When a model has only a throughput average, from burst replies or from unrated replies with fallback throughput, that value SHALL be shown in place of the average TPS with the lightning icon and labelled as throughput. Without any average, the average TPS SHALL read `–`.

#### Scenario: Only bursts

- **WHEN** every request of the model was a burst averaging 225 tokens per second
- **THEN** the control shows the lightning icon and `225.0 tok/s`

#### Scenario: Unrated replies with throughput

- **WHEN** every request of the model was a non-burst reply with fallback throughput averaging 120 tokens per second
- **THEN** the control shows the lightning icon and `120.0 tok/s` in place of the average speed

### Requirement: Dialog comparison

The dialog SHALL name the model whose averages it shows. Speed and TTFT SHALL each have a tile: during a request the live figure, a bar with a mark at the average, and the average; otherwise the average and the number of requests behind it. A model with only a throughput average SHALL show it as throughput rather than generation speed.

#### Scenario: Request in flight

- **WHEN** the dialog is open while a request streams
- **THEN** its live values update in place

#### Scenario: Throughput-only model

- **WHEN** the model has no sustained TPS average but has a fallback throughput average
- **THEN** its speed tile shows the throughput value and label
