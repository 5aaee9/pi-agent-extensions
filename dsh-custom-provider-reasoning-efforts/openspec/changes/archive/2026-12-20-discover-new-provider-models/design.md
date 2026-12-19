# Design

## Context

The package currently runs once on readiness and on command. In a disposable dsh 0.3.0-rc.2 web profile with plugin 0.3.0, the initial settings read emitted revision 0, adding a model emitted 1 and manual discovery wrote its levels at 2. A repeat command left the revision at 2. The Web picker already refreshes its catalog on settings changes. This checkout still targets the 0.2 host. Both host lines declare the same settings and credential events.

## Goals / Non-Goals

- Process additions from the live settings service without polling, global rescans or a new client component.
- Keep the existing startup and command contracts. Changing an existing model's fields alone, periodically refreshing endpoints and guessing missing levels are outside scope.

## Decisions

1. Subscribe to `settings/document-updated` in the injected settings context when automatic application is enabled. Filter by configured namespace and defer reads until after the callback because `describe()` can emit events itself. Capture the initial profile-owned route and model IDs at the first usable startup read before awaiting network I/O. The startup pass owns that snapshot. A file watcher would miss the host's effective configuration and lifecycle.
2. Compare unordered model IDs by route. Advance the snapshot before writing, remove deleted IDs from pending work and queue additions. A short debounce combines quick saves. Serialize background passes and keep additions received while busy for the next batch. A blanket busy flag would lose edits, and using revision alone would retrigger each write.
3. Reuse discovery and explicit intent planning with an optional set of target pairs. Restrict candidates before network access and filter all generated intents, including metadata. Keep the full profile for the actual write. A full automatic rerun could overwrite existing models and contact unrelated providers.
4. The Models page may save credentials after settings. Resolve credentials at dispatch. Observe `credentials/reference-updated` for matching new models, coalesce an early event and allow one follow-up when a probe raced a key save. Bound the pending window and avoid storing secrets. Credential changes alone never start a global scan.
5. Recheck target membership and route identity before committing and on the existing revision retry. Discard stale work after removal, replacement or unload. Dispose listeners, clear timers and abort pending fetches with the settings context. Reuse the guarded settings writer and the existing failure logging.

## Risks / Trade-offs

- A save can contact a configured gateway. Respect `discover`, `discoverRoutes` and `applyOnLoad`, and document the trigger.
- A gateway may omit levels or remain unavailable. Users can run `/reasoning-efforts discover` again or declare levels explicitly.
- Host versions differ in command registration. Verify with the target 0.3 package baseline before release and keep the change independent of the host migration.

## Migration Plan

No configuration migration is needed. Deploy the rebuilt host plugin once. Disabling automatic application stops background writes. Rolling back keeps previously persisted capabilities.
