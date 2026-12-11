# Design

## Context

Discovery drops the service_tiers field. The protocol guard in request-modes.ts also permits ordinary Responses and Fast on Completions. Preference resolution is already separate from activation.

## Goals / Non-Goals

Keep one decision for toggles, flags, generation, inherited compaction and footer. Do not change Daybreak, explicit default, save semantics or explicit compaction overrides.

## Decisions

- Store only recognized wire IDs in discovery and its cache. Codex metadata observed locally uses service_tiers objects with IDs priority and ultrafast. Do not infer tiers from additional_speed_tiers, model names, related slugs or another provider. Mixed inventories still own membership.
- Check the selected provider, actual Codex API and exact discovery entry against the current instance's discovery data. Do not require an explicit provider API or extend Pi model objects. Use the same reason for command and startup diagnostics; keep mutually exclusive flags and startup continuation.
- Filter after resolution, not on load. This preserves invalid settings for other models or future refreshes. Explain unsupported preferences on selection, not on each request. Re-render the footer after refresh. Inherited compaction uses the conversation model's active tier.
- Codex aliases qualify by route and exact ID even without an OpenAI prefix. Plain Responses, Completions and xAI do not qualify. Keep Daybreak's separate name and protocol guards. Explicit default turns acceleration off and needs no advertised tier.

## Risks / Trade-offs

- A fresh pre-change cache has no evidence of support. Keep normal cache and offline rules; suggest /sub2api-refresh when metadata is unavailable.
- Mixed Codex inventories can need one more manifest fetch per discovery. Keep enrichment best effort and do no network work during validation.
- Advertising a tier does not guarantee account entitlement. Verify protocol behavior with synthetic local relays, not live credentials.
