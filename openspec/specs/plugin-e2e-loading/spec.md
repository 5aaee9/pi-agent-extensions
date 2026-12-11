# plugin-e2e-loading Specification

## Purpose

Define how the repository exercises every supported workspace plugin through its real host, so entry registration, build artifacts, and isolated installation results become observable CI evidence without model or business API calls.

## Requirements

### Requirement: Every workspace plugin is discovered and exercised

CI SHALL discover every workspace package that declares a supported Pi or DSH manifest and SHALL execute that package's host loading check in the same run.

#### Scenario: A new manifest package is added

- **WHEN** a workspace package declares a Pi or DSH manifest and is included in the npm workspaces
- **THEN** the E2E run includes it without requiring a separate hard-coded package list

#### Scenario: An unsupported workspace package exists

- **WHEN** a workspace package has neither a supported Pi nor DSH manifest
- **THEN** the E2E run skips it and does not fail the whole run

### Requirement: Pi packages load through the Pi host

Each Pi package SHALL be packed into a tarball and installed with Pi's own install command into an isolated agent directory, leaving no host package resolvable from the install location. It SHALL then be loaded through the installed copy with the published Pi binary resolved from that package and matching its exact development dependency pin, in non-interactive RPC mode, offline, with isolated session and agent directories, and SHALL succeed only when the process exits 0 and returns a successful `get_commands` response.

#### Scenario: A Pi extension registers commands

- **WHEN** the runner loads a Pi package whose extensions register commands
- **THEN** the RPC response reports `get_commands` as successful and the package passes

#### Scenario: A Pi extension entry fails to register

- **WHEN** an extension entry throws while the Pi host loads it
- **THEN** the run reports that package as failed with the host's load diagnostics

#### Scenario: Local dependencies resolve the wrong Pi version

- **WHEN** the resolved Pi version differs from the package's development pin
- **THEN** the runner fails that package before loading it, reports the expected and installed versions, and asks for dependency installation

#### Scenario: A statically imported module is missing from the tarball

- **WHEN** a Pi package's entry statically imports a module its `files` allowlist does not ship
- **THEN** the run reports that package as failed with the host's load diagnostics, even though the module exists in the checkout

#### Scenario: A package imports a host path Pi does not map

- **WHEN** a Pi package imports a host module path that only resolves from a workspace `node_modules`
- **THEN** the run reports that package as failed, because the installed copy has no host package beside it

### Requirement: DSH packages load from their packed artifacts

Each DSH package SHALL be built, packed, installed into an isolated temporary prefix without peer re-resolution, and checked with the `release.smoke` script its manifest declares against the installed copy.

#### Scenario: A dsh plugin activates after a host bump

- **WHEN** the workspace pins a new dsh host line and the plugin still mounts its services
- **THEN** the packed and installed plugin passes its declared smoke check in the run

#### Scenario: A dsh smoke script is missing

- **WHEN** a DSH package does not declare a relative `.ts` `release.smoke` script
- **THEN** the run fails that package with an actionable manifest error instead of guessing an entry point

### Requirement: Loading runs stay offline and bounded

The E2E run SHALL make no model or business API calls, SHALL bound each package command with a timeout, and SHALL clean every temporary artifact it creates.

#### Scenario: A package command hangs

- **WHEN** a host or packaging command exceeds its timeout
- **THEN** the run reports the package as failed with the timed-out command and removes its temporary directory

### Requirement: Failures are aggregated and diagnosable

The run SHALL continue after an individual package failure, SHALL report per-package result with command, exit status, duration, and truncated output, and SHALL exit non-zero after printing the total, passed, and failed summary.

#### Scenario: One plugin fails among many

- **WHEN** one package fails and the rest pass
- **THEN** the run still executes every remaining package and lists the failed package in its failure report

### Requirement: The check is available in CI and by hand

The repository SHALL expose the run as the root `test:e2e` script, supporting `--kind` and repeatable `--package` filters and running discovered plugins with bounded concurrency, SHALL run affected packages (or full systems on shared changes and pushes to `main`) in the CI quality workflow after repository lint and type checks, and SHALL document its command, offline guarantees, discovery rules, and failure diagnostics in repository workflow documentation.

#### Scenario: CI runs the host loading gate

- **WHEN** a push or pull request reaches the quality workflow with affected packages or shared changes
- **THEN** `npm run test:e2e` runs for the affected packages (or all packages on shared changes/`main`) and a failing plugin fails the workflow
