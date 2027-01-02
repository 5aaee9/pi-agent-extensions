## MODIFIED Requirements

### Requirement: Display mode follows DSH

The control SHALL follow the DSH "Performance & usage" setting without a reload. Detailed SHALL show every field and open a dialog on click. Compact SHALL show only TPS and TTFT inline and SHALL also open the dialog on click.

#### Scenario: Switch to Compact

- **WHEN** the user changes the setting from Detailed to Compact
- **THEN** only TPS and TTFT remain

#### Scenario: Compact opens the dialog

- **WHEN** the setting is Compact and the user clicks the control
- **THEN** the speed dialog opens
