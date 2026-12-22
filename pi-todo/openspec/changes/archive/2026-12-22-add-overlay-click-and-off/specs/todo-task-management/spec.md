## ADDED Requirements

### Requirement: Collapse the panel with the mouse

In Pi's fullscreen mode a plain left click on the panel's heading SHALL collapse or expand the panel. Clicks with a modifier, clicks on other rows, and drags SHALL be left to Pi.

#### Scenario: Heading is clicked

- **WHEN** the user clicks the heading of an expanded panel
- **THEN** the panel shows its collapsed form, and a later click expands it

### Requirement: Turn the panel off

`maxWidgetLines` set to `0` SHALL draw no panel, including in tool-output expansion mode, and SHALL NOT affect the `todo` tool or `/todos`.

#### Scenario: Panel is off

- **WHEN** `maxWidgetLines` is `0` and tasks exist
- **THEN** no panel row is drawn
- **AND** `/todos` still lists the tasks
