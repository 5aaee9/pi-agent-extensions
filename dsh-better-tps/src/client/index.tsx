import { Boundary } from "./boundary.tsx";
import { createCompare } from "./compare/data.ts";
import { ModelSpeedPage } from "./compare/page.tsx";
import { NS, type ClientContext } from "./contracts.ts";
import { SpeedControl } from "./control.tsx";
import { DICT } from "./dictionary.ts";
import { Icon } from "./icons.tsx";
import { settingsLink } from "./settings-link.ts";

/** Services required before the control can replace the built-in one. */
export const inject = ["configForms", "connection", "locale", "sessions", "slots"] as const;

const DOCK = "conversation.composer.dock";
const SECTION = "settings.section";
const SECTION_ICON = "settings.section.icon";

/** Replace DSH's activity control under the composer and add a page to Settings. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, DICT), "dsh-better-tps: locale");
  const t = ctx.locale.bind(NS);
  const compare = createCompare(ctx.connection);
  const chatSettings = ctx.configForms.get("ui-chat");
  ctx.effect(
    () =>
      ctx.slots.inject(DOCK, () =>
        ctx.slots.register(
          // DSH shows the entry with the lowest priority for an id; its own has 0.
          { name: DOCK, id: "activity", order: 0, priority: -1, locale: NS },
          (props) => (
            <Boundary fallback={null}>
              <SpeedControl
                {...props}
                sessions={ctx.sessions}
                chatSettings={chatSettings}
                compare={compare}
                openPage={() => settingsLink(ctx.slots, NS)}
              />
            </Boundary>
          ),
        ),
      ),
    "dsh-better-tps: composer control",
  );
  ctx.effect(
    () =>
      ctx.slots.inject(SECTION, () =>
        ctx.slots.register<Pick<Parameters<typeof ModelSpeedPage>[0], "t">>(
          // After DSH's own Models page, which has order 10.
          { name: SECTION, id: NS, order: 15, locale: NS, label: () => t("pageTitle") },
          (props) => (
            <Boundary fallback={<p>{t("failed")}</p>}>
              <ModelSpeedPage compare={compare} t={props.t} />
            </Boundary>
          ),
        ),
      ),
    "dsh-better-tps: model speed page",
  );
  ctx.effect(
    () =>
      ctx.slots.inject(SECTION_ICON, () =>
        ctx.slots.register<{ size: number }>({ name: SECTION_ICON, id: NS }, ({ size }) => (
          <Icon name="speed" size={size} />
        )),
      ),
    "dsh-better-tps: page icon",
  );
}
