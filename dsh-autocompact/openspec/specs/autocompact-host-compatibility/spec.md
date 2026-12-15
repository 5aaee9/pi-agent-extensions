# autocompact-host-compatibility Specification

## Purpose

Define when dsh can load `@indexyz/dsh-autocompact` and preserve command overrides, region selection, preset lookup and the composer settings entry across host upgrades.

## Requirements

### Requirement: Supported dsh hosts

The plugin SHALL support dsh `>=0.3.0-rc.2 <0.4.0-0` and keep existing configuration keys.

#### Scenario: Install on the target host

- **WHEN** a user installs the published package in a dsh 0.3.0-rc.2 web profile
- **THEN** the host can activate the plugin without a version exemption

#### Scenario: Install on the previous host line

- **WHEN** dsh 0.2.x evaluates this release for installation
- **THEN** the host can identify the unsupported version from the package manifest

#### Scenario: The model reaches its configured threshold

- **WHEN** a live session with an eligible history passes its threshold before a step
- **THEN** the plugin requests region compaction from that agent’s backend and the composer shows the persisted threshold
