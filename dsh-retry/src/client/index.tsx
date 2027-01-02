/**
 * Browser half of `@indexyz/dsh-retry`: the composer retry pill with its
 * history dialog, and the Settings → Retry page with the session overview and
 * the policy editor.
 *
 * @module @indexyz/dsh-retry/client
 */
import * as React from "react";

import { PageCrashBoundary, PillCrashBoundary } from "./boundary.tsx";
import type { ClientContext, DockProps, SectionProps } from "./contracts.ts";
import { NS } from "./contracts.ts";
import { DICT } from "./dictionary.ts";
import { RetryPill } from "./pill.tsx";
import { RetryPage } from "./settings/page.tsx";
import { bindContext, effectiveSettingsLink } from "./services.ts";
import { STYLES } from "./styles.ts";

/** Client services required before this half mounts. */
export const inject = ["locale", "slots"] as const;

const DOCK = "conversation.composer.dock";
const SECTION = "settings.section";
const SECTION_ICON = "settings.section.icon";

/** A small circular-arrow glyph for the Settings navigation row. */
function RetrySectionIcon({ size }: { readonly size: number }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.75" />
      <path d="M13.4 2.6v3h-3" />
    </svg>
  );
}

/** Register dictionaries, the composer pill, and the Settings section. */
export function apply(ctx: ClientContext): void {
  bindContext(ctx);
  ctx.effect(() => ctx.locale.register(NS, DICT), "dsh-retry: dictionaries");
  const t = ctx.locale.bind(NS);

  ctx.effect(
    () =>
      ctx.slots.inject(DOCK, () =>
        ctx.slots.register({ name: DOCK, id: NS, order: 20 }, (props: DockProps) => (
          <PillCrashBoundary>
            <RetryPill {...props} t={t} openSettings={effectiveSettingsLink()} />
          </PillCrashBoundary>
        )),
      ),
    "dsh-retry: composer pill",
  );

  ctx.effect(
    () =>
      ctx.slots.inject(SECTION, () =>
        ctx.slots.register(
          { name: SECTION, id: NS, order: 16, locale: NS, label: () => t("pageTitle") },
          (props: SectionProps) => (
            <PageCrashBoundary title={t("pageTitle")} hint={t("failed")}>
              <style>{STYLES}</style>
              <RetryPage {...props} t={t} />
            </PageCrashBoundary>
          ),
        ),
      ),
    "dsh-retry: settings section",
  );

  ctx.effect(
    () =>
      ctx.slots.inject(SECTION_ICON, () =>
        ctx.slots.register(
          { name: SECTION_ICON, id: NS },
          ({ size }: { readonly size: number }) => <RetrySectionIcon size={size} />,
        ),
      ),
    "dsh-retry: settings icon",
  );
}
