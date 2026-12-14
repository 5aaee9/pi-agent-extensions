# codex-persistent Specification

## Purpose

Let users select Persistent for long tasks on GPT-6.3 Astra through the existing Pi thinking cycle.

## Requirements

### Requirement: Discovery and reasoning levels

The extension SHALL enable Persistent only for a Sub2API GPT-6.3 Astra Codex route whose manifest advertises persistent. The capability SHALL survive a cache round trip. The extension SHALL remove /toggle-ultra and never map max to ultra. Ultrafast SHALL remain independent.

#### Scenario: Old cache

- **WHEN** a cached model lists ultra and lacks persistent
- **THEN** ordinary model access remains available without Ultra or Persistent

#### Scenario: Missing capability

- **WHEN** the manifest omits persistent or a successful refresh removes it
- **THEN** the extension offers no Persistent mode and sends no Persistent override

### Requirement: Thinking cycle

The main editor's thinking cycle SHALL offer Persistent after max for an eligible model, display [PERSISTENT] while active and return to low on the next cycle. Selecting other levels, switching models or reloading SHALL clear the override. The extension SHALL leave other models, dialogs and saved preferences alone.

#### Scenario: Cycle in and out

- **WHEN** the user presses Shift+Tab twice from max on an eligible Astra model
- **THEN** the first press activates Persistent and the second selects ordinary low

### Requirement: Persistent generation

Eligible generations in Persistent mode SHALL use Codex effort disabled with developer guidance and a UTC task deadline. A new user task SHALL start a fresh budget. Tool continuations SHALL retain the deadline until renewal. Leaving Persistent SHALL remove the override and its instructions from future requests.

#### Scenario: Long task

- **WHEN** the user starts a Persistent task and it continues through multiple tool calls
- **THEN** requests carry a 24-hour budget, renewed after 12 hours, with no duplicate instructions per request

#### Scenario: Ordinary generation resumes

- **WHEN** the user leaves Persistent
- **THEN** the next request carries the selected ordinary effort and no Persistent guidance or deadline
