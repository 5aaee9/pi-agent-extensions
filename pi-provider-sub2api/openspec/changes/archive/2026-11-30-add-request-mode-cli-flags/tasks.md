# Tasks

## 1. Implement startup flags

- [x] 1.1 Register boolean `fast` and `ultrafast` extension flags and apply exactly one supplied flag to the initial selected model's temporary request-mode state during `session_start`; verify `npm run typecheck --workspace @indexyz/pi-provider-sub2api` passes and both flags appear in Pi help.
- [x] 1.2 Preserve existing request-mode guards and add real Pi host coverage for `--fast`, `--ultrafast`, saved-tier override, unsupported models, and conflicting flags; verify the targeted `scripts/e2e/pi/pi-provider-sub2api-modes*.e2e.ts` scenario passes against the packed package and the local relay.

## 2. Document and release

- [x] 2.1 Document `--fast` and `--ultrafast`, their initial-model scope, temporary lifetime, mutual exclusion, and supported protocol behavior in `pi-provider-sub2api/README.md`; verify every documented invocation matches the registered flags and existing mode rules.
- [x] 2.2 Record the published-package release decision for `@indexyz/pi-provider-sub2api`; verify the release-impact gate recognizes the package change as covered.
- [x] 2.3 Run scoped formatting, lint, package checks, and Pi end-to-end verification; verify `npx oxfmt --check pi-provider-sub2api .changeset`, `npx oxlint --deny-warnings pi-provider-sub2api`, `npm run check --workspace @indexyz/pi-provider-sub2api`, and `npm run test:e2e -- --package @indexyz/pi-provider-sub2api` pass.

## Workflow follow-up

- Archive the change after implementation and verification are complete.
- Re-run OpenSpec validation after archiving.
