# skill-suggestions Specification

## Purpose

Define the order in which typing `$` offers the loaded skills.

## ADDED Requirements

### Requirement: Skills in recent use come first

Typing `$` SHALL offer the skills with the highest recent use first, and the others after them in Pi's order. A use SHALL count half as much after two weeks. While a name is being typed, a better match SHALL come before a more used skill.

#### Scenario: Used in an earlier session

- **WHEN** a prompt with `$known` was sent in one Pi process and `$` is typed in another
- **THEN** `known` is the first suggestion

#### Scenario: Full name typed

- **WHEN** `$tdd` is typed and a skill `attd` has been used more than `tdd`
- **THEN** `tdd` is the first suggestion

### Requirement: Sending a prompt counts as use

A prompt a person sends with `$name` or `/skill:name` for a loaded skill SHALL count as one use of that skill. A prompt sent by an extension, and a `$name` that does not invoke a skill, SHALL NOT count.

#### Scenario: Named twice in one prompt

- **WHEN** a prompt names `$known` twice
- **THEN** it counts as one use

#### Scenario: Counts cannot be saved

- **WHEN** the usage file cannot be written
- **THEN** the prompt and its skill block are sent as usual, and the user is warned once in that session
