import { Type } from "typebox";
import { Compile } from "typebox/compile";

const OptionalKeyBindingSchema = Type.Optional(
  Type.Union([Type.String(), Type.Array(Type.String())]),
);

const EMPTY_EDITOR_NAV_KEYS = [
  "close",
  "nextOptionWhenEmpty",
  "nextTabWhenEmpty",
  "previousOptionWhenEmpty",
  "previousTabWhenEmpty",
] as const;

function keymapSection(keys: readonly string[]) {
  const properties: Record<string, typeof OptionalKeyBindingSchema> = {};
  for (const key of keys) {
    properties[key] = OptionalKeyBindingSchema;
  }
  return Type.Object(properties);
}

const AskNotificationChannelSchema = Type.Union([
  Type.Literal("bell"),
  Type.Literal("osc9"),
  Type.Literal("osc777"),
  // Retired: still accepted in existing files so they stay valid, then dropped on load.
  Type.Literal("osc7501"),
  Type.Object({
    command: Type.String(),
    type: Type.Literal("command"),
  }),
]);

const AskConfigFileV5Schema = Type.Object({
  schemaVersion: Type.Literal(5),
  answer: Type.Optional(
    Type.Object({
      extractionModels: Type.Optional(
        Type.Array(Type.Object({ id: Type.String(), provider: Type.String() })),
      ),
      extractionRetries: Type.Optional(Type.Number()),
      extractionTimeoutMs: Type.Optional(Type.Number()),
    }),
  ),
  behaviour: Type.Optional(
    Type.Object({
      autoSubmitWhenAnsweredWithoutNotes: Type.Optional(Type.Boolean()),
      confirmDismissWhenDirty: Type.Optional(Type.Boolean()),
      doublePressReviewShortcuts: Type.Optional(Type.Boolean()),
      presentSingleAsMulti: Type.Optional(Type.Boolean()),
      questionTimeoutSeconds: Type.Optional(Type.Number()),
      showFooterHints: Type.Optional(Type.Boolean()),
    }),
  ),
  keymaps: Type.Optional(
    Type.Object({
      global: keymapSection(["collapse", "dismiss", "settings"]),
      main: keymapSection([
        "cancel",
        "cancelWithReason",
        "changeQuestionType",
        "confirm",
        "nextOption",
        "nextTab",
        "optionNote",
        "previousOption",
        "previousTab",
        "questionNote",
        "skipQuestion",
        "toggle",
      ]),
      editor: keymapSection([...EMPTY_EDITOR_NAV_KEYS, "submit"]),
      noteEditor: keymapSection([...EMPTY_EDITOR_NAV_KEYS, "save"]),
      settingsModal: keymapSection(["close", "nextOption", "previousOption", "toggle"]),
    }),
  ),
  notifications: Type.Optional(
    Type.Object({
      channels: Type.Optional(Type.Array(AskNotificationChannelSchema)),
      enabled: Type.Optional(Type.Boolean()),
    }),
  ),
});

export type AskNotificationChannel =
  | "bell"
  | "osc9"
  | "osc777"
  | { command: string; type: "command" };

type EmptyEditorNavKey = (typeof EMPTY_EDITOR_NAV_KEYS)[number];

/** `collapse`, `skipQuestion` and `cancelWithReason` may be empty, which turns them off. */
export interface AskConfigKeymaps {
  editor: Record<EmptyEditorNavKey | "submit", string[]>;
  global: Record<"collapse" | "dismiss" | "settings", string[]>;
  main: Record<
    | "cancel"
    | "cancelWithReason"
    | "changeQuestionType"
    | "confirm"
    | "nextOption"
    | "nextTab"
    | "optionNote"
    | "previousOption"
    | "previousTab"
    | "questionNote"
    | "skipQuestion"
    | "toggle",
    string[]
  >;
  noteEditor: Record<EmptyEditorNavKey | "save", string[]>;
  settingsModal: Record<"close" | "nextOption" | "previousOption" | "toggle", string[]>;
}

export interface AskConfig {
  answer: {
    extractionModels: Array<{ id: string; provider: string }>;
    extractionRetries: number;
    extractionTimeoutMs: number;
  };
  behaviour: {
    autoSubmitWhenAnsweredWithoutNotes: boolean;
    confirmDismissWhenDirty: boolean;
    doublePressReviewShortcuts: boolean;
    presentSingleAsMulti: boolean;
    /** 0 waits for an answer forever. */
    questionTimeoutSeconds: number;
    showFooterHints: boolean;
  };
  keymaps: AskConfigKeymaps;
  notifications: {
    channels: AskNotificationChannel[];
    enabled: boolean;
  };
}

type KeyBindingInput = string | string[];

export interface AskConfigFileV5 {
  schemaVersion: 5;
  answer?: Partial<AskConfig["answer"]>;
  behaviour?: Partial<AskConfig["behaviour"]>;
  keymaps?: {
    [C in keyof AskConfigKeymaps]: Partial<Record<keyof AskConfigKeymaps[C], KeyBindingInput>>;
  };
  notifications?: {
    channels?: Array<AskNotificationChannel | "osc7501">;
    enabled?: boolean;
  };
}

let validator: ReturnType<typeof Compile<typeof AskConfigFileV5Schema>> | undefined;

export function isAskConfigFileV5(value: unknown): value is AskConfigFileV5 {
  validator ??= Compile(AskConfigFileV5Schema);
  return validator.Check(value);
}
