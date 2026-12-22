## Why

Typing `$` lists skills in the order Pi loaded them, twenty at most. Someone with many skills has to type part of a name every time, even for the two or three they use daily.

## What Changes

- The `$` list puts the skills used most in recent weeks first. The rest keep Pi's order.
- A prompt a person sends with `$name` or `/skill:name` counts as a use. The counts are kept in `pi-skill-usage.json` in Pi's agent directory.

## Capabilities

### New Capabilities

- `skill-suggestions`: the order in which `$` offers skills, and what decides it.

## Impact

`pi-skill/index.ts`, a new `pi-skill/usage.ts`, and one new file in the agent directory. What the model receives does not change.
