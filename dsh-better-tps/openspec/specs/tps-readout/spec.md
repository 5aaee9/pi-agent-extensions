# tps-readout Specification

## Purpose

Define what the control under the composer and its dialog show in each state.

## Requirements

### Requirement: The built-in speed control is replaced

With the plugin enabled, the composer SHALL show exactly one activity control, the plugin's, in the built-in one's position. The usage control beside it SHALL be unchanged. Disabling or removing the plugin SHALL restore the built-in control.

#### Scenario: Plugin enabled

- **WHEN** a session with completed requests is open
- **THEN** one activity control is visible and the built-in whole-session speed is not

#### Scenario: Plugin removed

- **WHEN** the plugin is removed and the page reloaded
- **THEN** the built-in activity control is back

### Requirement: Native presentation

The control SHALL be built from DSH-styled HTML elements and icons, not from symbol characters. It SHALL start with a state icon: running, last turn completed, or last turn did not complete. The state icon and every icon that stands for a figure SHALL have a text label for assistive technology, and every figure SHALL have a tooltip naming it. The running icon SHALL NOT rotate when the user prefers reduced motion.

#### Scenario: Unfamiliar icon

- **WHEN** the user points at the figure beside the thinking icon
- **THEN** a tooltip names it as thinking tokens

### Requirement: Status while a request runs

While a request is in flight, the control SHALL show live TPS and TTFT, each followed by the serving model's average, then visible output tokens, thinking tokens and thinking time, and the request's number in the turn from the second on. An unavailable live TPS SHALL read `–`, a missing average SHALL be left out, and the other fields SHALL appear only when they have a value. TTFT SHALL count up until the first token.

#### Scenario: Waiting for the first token

- **WHEN** a request was sent 1.2 s ago, nothing has arrived and the model averages 52.3 and 1.1 s
- **THEN** the control shows `– tok/s avg 52.3` and `TTFT 1.2s avg 1.1s`

#### Scenario: Streaming

- **WHEN** the second request of a turn streams its answer after 4 s of visible thinking
- **THEN** the control shows speed, TTFT, output tokens, `1.9K · 4.0s` beside the thinking icon, and `2` beside the requests icon

#### Scenario: First request of a model

- **WHEN** a model without averages streams at 48.6 tokens per second
- **THEN** the control shows `48.6 tok/s` without an average

### Requirement: Status while tools run

While a turn is active between requests, the control SHALL show the serving model's average TPS and TTFT, the time since the turn started, the number of requests so far and their visible output tokens.

#### Scenario: Tool running

- **WHEN** the first request of a turn ended with a tool call 12.3 s after the turn started
- **THEN** the control shows both averages, including that request, then `12.3s`, `1` request and its output tokens

### Requirement: Status between turns

With no turn active, the control SHALL show the average TPS and TTFT of the model that served the latest request, and the session's measured turns with their total duration, requests, visible output tokens and thinking tokens. Without a measured request it SHALL show nothing.

#### Scenario: Three turns

- **WHEN** three turns totalling 4 min 12 s made 14 requests
- **THEN** the control shows `avg 52.4 tok/s`, `TTFT avg 1.0s`, `3 turns · 4m 12s`, then 14 requests and the token counts

#### Scenario: Last turn stopped

- **WHEN** the user stopped the last turn while its request streamed
- **THEN** the state icon shows that the last turn did not complete

### Requirement: Burst marker

When a model has only a throughput average, from burst replies or from unrated replies with fallback throughput, that value SHALL be shown in place of the average TPS with the lightning icon and labelled as throughput. Without any average, the average TPS SHALL read `–`.

#### Scenario: Only bursts

- **WHEN** every request of the model was a burst averaging 225 tokens per second
- **THEN** the control shows the lightning icon and `225.0 tok/s`

#### Scenario: Unrated replies with throughput

- **WHEN** every request of the model was a non-burst reply with fallback throughput averaging 120 tokens per second
- **THEN** the control shows the lightning icon and `120.0 tok/s` in place of the average speed

### Requirement: Narrow windows

A figure that does not fit SHALL be left out as a whole, the last ones first. Up to a window width of 600 px, the averages beside live figures and the speed unit SHALL be left out so that TTFT stays visible; the dialog still shows them.

#### Scenario: Phone width

- **WHEN** a request streams in a 390 px wide window
- **THEN** live TPS and TTFT are both completely visible

### Requirement: Colour compares live figures with the average

Live TPS and a final TTFT SHALL be coloured by how they compare with the model's average: good from 75 %, a warning from 40 %, bad below. TTFT SHALL be compared inversely. Without an average no colour SHALL be used.

#### Scenario: Slow request

- **WHEN** a model averaging 52.3 streams at 15 tokens per second
- **THEN** the live TPS has the error colour

### Requirement: Display mode follows DSH

The control SHALL follow the DSH "Performance & usage" setting without a reload. Detailed SHALL show every field and open a dialog on click. Compact SHALL show only TPS and TTFT inline and SHALL also open the dialog on click.

#### Scenario: Switch to Compact

- **WHEN** the user changes the setting from Detailed to Compact
- **THEN** only TPS and TTFT remain

#### Scenario: Compact opens the dialog

- **WHEN** the setting is Compact and the user clicks the control
- **THEN** the speed dialog opens

### Requirement: Dialog comparison

The dialog SHALL name the model whose averages it shows. Speed and TTFT SHALL each have a tile: during a request the live figure, a bar with a mark at the average, and the average; otherwise the average and the number of requests behind it. A model with only a throughput average SHALL show it as throughput rather than generation speed.

#### Scenario: Request in flight

- **WHEN** the dialog is open while a request streams
- **THEN** its live values update in place

#### Scenario: Throughput-only model

- **WHEN** the model has no sustained TPS average but has a fallback throughput average
- **THEN** its speed tile shows the throughput value and label

### Requirement: Dialog details

Below the tiles, the dialog SHALL list the tokens and thinking time of the request in flight, and the session's turns, steps, requests, LLM time, tool time, input, cache-read, visible output and thinking tokens. Rows without a value SHALL be omitted.

#### Scenario: No tools used

- **WHEN** the session never ran a tool
- **THEN** the tool time row is absent

### Requirement: Closing the dialog

The dialog SHALL close on Escape, on a click outside it, and on another click on the control.

#### Scenario: Escape

- **WHEN** the user presses Escape
- **THEN** the dialog closes

### Requirement: Refresh rate

Displayed live values SHALL refresh at most four times per second regardless of how fast fragments arrive. With no turn active the control SHALL run no timer.

#### Scenario: Fast stream

- **WHEN** 500 fragments arrive in one second
- **THEN** the displayed speed changes at most four times in that second

### Requirement: Reconnecting during a request

When the page is opened or reconnects during a request, the control SHALL resume live figures from the part of the stream the Host replays.

#### Scenario: Reload while streaming

- **WHEN** the user reloads the page 10 s into a streaming answer
- **THEN** the control shows live TPS without waiting for the next request

### Requirement: Localised and contained

Labels SHALL be available in English and Chinese, with English for other languages. A failure in the plugin's control SHALL NOT affect the composer or the rest of the page.

#### Scenario: Chinese interface

- **WHEN** DSH runs in Chinese
- **THEN** the control and dialog labels are Chinese

### Requirement: Dialog compares with the usual speed

When the model has at least ten requests with a TPS in the last 30 days over all sessions, the dialog SHALL show their median and how much slower or faster the live TPS is, or the session's average when there is none. A difference below 10 % SHALL read as about the same. The dialog SHALL have a button that opens the Model speed page, except where Settings cannot be opened on a page.

#### Scenario: Slow session

- **WHEN** a session averages 50 tokens per second with a model whose 30-day median is 100
- **THEN** the dialog says that the model is 50 % slower in this session
