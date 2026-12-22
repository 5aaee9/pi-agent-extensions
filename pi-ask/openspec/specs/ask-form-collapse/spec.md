# ask-form-collapse Specification

## Purpose

Let the user read the conversation behind an open ask form without losing the answers.

## Requirements

### Requirement: Collapse an open form

The key in `keymaps.global.collapse` (default `ctrl+]`) SHALL collapse an open form to one line that names the waiting question and the number of answered ones, and SHALL expand it with every answer, note and draft unchanged. While collapsed, the form SHALL ignore every other key.

#### Scenario: Collapse and expand

- **WHEN** the user collapses a partly answered form and expands it again
- **THEN** the answers, notes and draft are unchanged

#### Scenario: Another key while collapsed

- **WHEN** the user presses any other key, including the dismiss key, while the form is collapsed
- **THEN** nothing is answered and the form is not dismissed

### Requirement: The collapse key is optional

An empty `keymaps.global.collapse` SHALL turn collapsing off. A keymap file without the action SHALL get the default key, unless the file already binds that key.

#### Scenario: Existing keymap uses the key

- **WHEN** a file without `global.collapse` binds `ctrl+]` to another action
- **THEN** that binding keeps working and collapsing is off
