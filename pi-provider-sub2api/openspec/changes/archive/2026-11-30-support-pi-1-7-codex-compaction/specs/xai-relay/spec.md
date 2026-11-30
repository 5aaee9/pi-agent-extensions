# Spec Delta

## MODIFIED Requirements

### Requirement: Supported Pi baseline

The package SHALL require Pi 1.6.1 or newer and SHALL use Pi 1.7.0 for baseline implementation and acceptance. The installation instructions SHALL state the minimum.

#### Scenario: Baseline acceptance

- **WHEN** the extension is verified for release
- **THEN** host loading and the xAI conversation checks run on Pi 1.7.0
- **AND** the packed extension replays a Codex checkpoint across an effort change on the minimum host, Pi 1.6.1
