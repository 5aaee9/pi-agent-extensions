import { Boundary } from "./boundary.tsx";
import { NS, type ClientContext } from "./contracts.ts";
import { SpeedControl } from "./control.tsx";
import { DICT } from "./dictionary.ts";

/** Services required before the control can replace the built-in one. */
export const inject = ["configForms", "locale", "sessions", "slots"] as const;

const DOCK = "conversation.composer.dock";

/** Replace DSH's activity control under the composer. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, DICT), "dsh-better-tps: locale");
  const chatSettings = ctx.configForms.get("ui-chat");
  ctx.effect(
    () =>
      ctx.slots.inject(DOCK, () =>
        ctx.slots.register(
          // DSH shows the entry with the lowest priority for an id; its own has 0.
          { name: DOCK, id: "activity", order: 0, priority: -1, locale: NS },
          (props) => (
            <Boundary fallback={null}>
              <SpeedControl {...props} sessions={ctx.sessions} chatSettings={chatSettings} />
            </Boundary>
          ),
        ),
      ),
    "dsh-better-tps: composer control",
  );
}
