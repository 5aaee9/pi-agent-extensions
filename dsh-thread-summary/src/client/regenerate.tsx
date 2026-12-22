/** Session menu entry that writes a new title for one session. */
import { useEffect, useRef, useState } from "react";
import { IconRefreshOutlineRegular, MenuItemButton } from "@deepseek-ai/dsh-client-ui-primitives";
import { REGENERATE_ENDPOINT } from "../shared.ts";

/** The generic Connection call face the entry uses. */
export interface ConnectionFace {
  readonly rpc: {
    call(
      channel: string,
      method: string,
      payload: unknown,
    ): Promise<{ ok: true; value: unknown } | { ok: false; error?: { message?: string } }>;
  };
}

/** What the host's session menu passes to each entry. */
export interface SessionMenuItemProps {
  readonly sessionId: string;
  readonly useMenuOpenState: () => readonly [boolean, (open: boolean) => void];
}

/**
 * Ask the Host for a new title and keep the menu open until it answers, so the
 * user sees progress and a failure where they clicked.
 */
export function RegenerateItem({
  sessionId,
  useMenuOpenState,
  connection,
  t,
}: SessionMenuItemProps & {
  readonly connection: () => ConnectionFace | undefined;
  readonly t: (key: string) => string;
}): JSX.Element {
  const [, setMenuOpen] = useMenuOpenState();
  const [state, setState] = useState<"idle" | "running" | "failed">("idle");
  const [reason, setReason] = useState("");
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const regenerate = async (): Promise<void> => {
    if (state === "running") return;
    setState("running");
    let failure = "";
    try {
      const face = connection();
      if (face === undefined) throw new Error(t("regenerateFailed"));
      const result = await face.rpc.call("/api", REGENERATE_ENDPOINT, { sessionId });
      if (!result.ok) failure = result.error?.message ?? t("regenerateFailed");
    } catch (error) {
      failure = error instanceof Error ? error.message : t("regenerateFailed");
    }
    // The user may have closed this menu, and opened another one, meanwhile.
    if (!mountedRef.current) return;
    if (failure === "") {
      setMenuOpen(false);
      return;
    }
    setReason(failure);
    setState("failed");
  };

  const label = { idle: "regenerate", running: "regenerating", failed: "regenerateFailed" }[state];
  return (
    <MenuItemButton
      icon={<IconRefreshOutlineRegular size={14} />}
      onSelect={() => void regenerate()}
    >
      <span aria-live="polite" title={reason === "" ? undefined : reason}>
        {t(label)}
      </span>
    </MenuItemButton>
  );
}
