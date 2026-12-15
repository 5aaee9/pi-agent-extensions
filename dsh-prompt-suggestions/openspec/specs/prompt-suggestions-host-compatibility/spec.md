# prompt-suggestions-host-compatibility Specification

## Purpose

Define when dsh can load `@indexyz/dsh-prompt-suggestions` and preserve turn eligibility, cancellation, authenticated route and draft acceptance across host upgrades.

## Requirements

### Requirement: Supported dsh hosts

The plugin SHALL support dsh `>=0.3.0-rc.2 <0.4.0-0` and keep existing configuration keys.

#### Scenario: Install on the target host

- **WHEN** a user installs the published package in a dsh 0.3.0-rc.2 web profile
- **THEN** the host can activate the plugin without a version exemption

#### Scenario: Install on the previous host line

- **WHEN** dsh 0.2.x evaluates this release for installation
- **THEN** the host can identify the unsupported version from the package manifest

#### Scenario: A watched session receives a live reply

- **WHEN** a live eligible turn completes and the model produces a suggestion for an empty composer
- **THEN** accepting the suggestion fills the draft without submitting a message or scheduling another turn
