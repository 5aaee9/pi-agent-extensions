## ADDED Requirements

### Requirement: Dialog compares with the usual speed

When the model has at least ten requests with a TPS in the last 30 days over all sessions, the dialog SHALL show their median and how much slower or faster the live TPS is, or the session's average when there is none. A difference below 10 % SHALL read as about the same. The dialog SHALL have a button that opens the Model speed page, except where Settings cannot be opened on a page.

#### Scenario: Slow session

- **WHEN** a session averages 50 tokens per second with a model whose 30-day median is 100
- **THEN** the dialog says that the model is 50 % slower in this session
