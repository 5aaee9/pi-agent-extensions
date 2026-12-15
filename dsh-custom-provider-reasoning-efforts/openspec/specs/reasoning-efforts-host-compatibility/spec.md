# reasoning-efforts-host-compatibility Specification

## Purpose

Define when dsh can load `@indexyz/dsh-custom-provider-reasoning-efforts` and preserve command registration, profile writes and provider discovery across host upgrades.

## Requirements

### Requirement: Supported dsh hosts

The plugin SHALL support dsh `>=0.3.0-rc.2 <0.4.0-0` and keep existing configuration keys.

#### Scenario: Install on the target host

- **WHEN** a user installs the published package in a dsh 0.3.0-rc.2 web profile
- **THEN** the host can activate the plugin without a version exemption

#### Scenario: Install on the previous host line

- **WHEN** dsh 0.2.x evaluates this release for installation
- **THEN** the host can identify the unsupported version from the package manifest

#### Scenario: A custom provider declares reasoning levels

- **WHEN** the user applies declarations with `/reasoning-efforts` on a writable profile
- **THEN** the plugin updates the declared models through settings and preserves unrelated provider data
