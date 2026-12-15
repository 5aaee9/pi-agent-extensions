# thread-summary-host-compatibility Specification

## Purpose

Define when dsh can load `@indexyz/dsh-thread-summary` and preserve first-prompt titles, replay, manual rename and model selection across host upgrades.

## Requirements

### Requirement: Supported dsh hosts

The plugin SHALL support dsh `>=0.3.0-rc.2 <0.4.0-0` and keep existing configuration keys.

#### Scenario: Install on the target host

- **WHEN** a user installs the published package in a dsh 0.3.0-rc.2 web profile
- **THEN** the host can activate the plugin without a version exemption

#### Scenario: Install on the previous host line

- **WHEN** dsh 0.2.x evaluates this release for installation
- **THEN** the host can identify the unsupported version from the package manifest

#### Scenario: A first prompt generates a title

- **WHEN** a new session logs the main request route after its first human prompt
- **THEN** the configured summary route can generate a title that survives replay and cannot override a later manual rename
