# prompt-suggestions-generation Specification

## Purpose

Define which model writes suggestions and how the user replaces one.

## Requirements

### Requirement: A chosen model writes suggestions

The `model` setting (`provider/model-id`) SHALL choose the model for suggestions. An empty value SHALL use the conversation's current model. When a chosen model fails, the plugin SHALL show no suggestion and SHALL NOT use another model.

#### Scenario: Separate model

- **WHEN** `model` names a small model and a reply completes
- **THEN** the suggestion request goes to the small model and the conversation keeps its own

#### Scenario: Setting is cleared

- **WHEN** the user selects the conversation's model again
- **THEN** the next suggestion uses the conversation's model without a restart

### Requirement: Down Arrow replaces a suggestion

While a suggestion is visible, a bare Down Arrow SHALL show a different one, telling the model which ones were already shown. One reply SHALL cost at most four model requests; after that the key SHALL cycle through the known suggestions. An open menu or a custom binding of the key SHALL keep it.

#### Scenario: Another suggestion

- **WHEN** the user presses Down Arrow on the only suggestion
- **THEN** one model request is made and its suggestion replaces the visible one

#### Scenario: Limit reached

- **WHEN** four requests were made for the reply and the user presses Down Arrow
- **THEN** a known suggestion is shown and no request is made
