# Spec Delta

## ADDED Requirements

### Requirement: Startup service-tier flags

The extension SHALL register boolean CLI flags `--fast` and `--ultrafast`. When exactly one flag is supplied, the initial selected model SHALL receive that temporary service-tier preference if the model supports the corresponding request mode, using the same request payload and footer behavior as the matching toggle command. The preference SHALL remain scoped to that provider/model, reset on reload, and be saved only through the existing explicit save command.

#### Scenario: Start with Fast

- **WHEN** Pi starts with `--fast` and the initial selected model supports Fast
- **THEN** the first eligible request uses `service_tier: "priority"`
- **AND** the selected model shows the active Fast indicator
- **AND** the configuration file is unchanged

#### Scenario: Start with Ultrafast

- **WHEN** Pi starts with `--ultrafast` and the initial selected model supports Ultrafast
- **THEN** the first eligible request uses `service_tier: "ultrafast"`
- **AND** the selected model shows the active Ultrafast indicator
- **AND** the configuration file is unchanged

#### Scenario: Startup flag overrides the saved tier temporarily

- **WHEN** the selected model has a saved tier and Pi starts with the other supported tier flag
- **THEN** requests use the startup flag's tier for that model during the current extension instance
- **AND** the saved tier remains unchanged on disk

#### Scenario: Unsupported startup selection

- **WHEN** a startup tier flag is supplied and the initial selected model does not support that tier
- **THEN** the extension reports that the selected model does not support the requested mode
- **AND** it leaves the model's temporary and saved preferences unchanged

#### Scenario: Conflicting startup flags

- **WHEN** Pi starts with both `--fast` and `--ultrafast`
- **THEN** the extension reports that the flags are mutually exclusive
- **AND** it leaves request-mode state unchanged

#### Scenario: No startup flag

- **WHEN** Pi starts without either tier flag
- **THEN** existing saved and temporary request-mode resolution is unchanged
