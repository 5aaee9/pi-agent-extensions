# ask-config-save Specification

## Purpose

Keep the config file whole for every process that reads it.

## Requirements

### Requirement: Save in one step

Saving SHALL replace the config file's content in one step. It SHALL keep a symlink and the file's permissions, and SHALL fail without changing a read-only file.

#### Scenario: Read during a save

- **WHEN** another process reads the file while it is being saved
- **THEN** it reads the complete old or the complete new content

#### Scenario: Read-only file

- **WHEN** the config file is read-only
- **THEN** saving fails and the file is unchanged
