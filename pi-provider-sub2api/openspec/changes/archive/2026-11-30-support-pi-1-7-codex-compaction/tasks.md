# Tasks

## 1. Host baseline

- [x] 1.1 Pin the package's Pi development dependencies to 1.7.0, refresh the workspace lockfile and confirm the installed Pi reports that version. Document the package's minimum of 1.6.1 in its README and record a minor release intent explaining the host requirement and restored replay.

## 2. Codex checkpoint replay

- [x] 2.1 Reproduce the existing low-to-high effort failure on Pi 1.7.0. Extend the packed-extension scenarios to exercise an unchanged effort and a change within retained history that remains effective in the live tail. Inspect the request-level effort, ordered changes and opaque checkpoint on the local relay.
- [x] 2.2 Render the checkpoint prefix using Pi's Codex request serializer and preserve the effective effort across the splice. Run the effort scenarios, including a later change and a resumed checkpoint, and verify that the correct effort accompanies each surviving turn.

## 3. Release verification

- [x] 3.1 Load the packed extension on Pi 1.6.1 and exercise the low-to-high checkpoint replay against a local relay. Verify the encrypted checkpoint and the selected effort both reach the subsequent request.
- [x] 3.2 Run the package's format, lint, type and unit checks, packed load check and Pi 1.7.0 end-to-end suite. Verify that the native compaction and xAI relay scenarios pass.

## Workflow follow-up

- Archive the verified change and include its release intent in the Pi release preparation.
