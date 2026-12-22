import assert from "node:assert/strict";
import { test } from "vitest";
import { DEFAULT_ASK_CONFIG } from "../src/config/defaults.ts";
import { CURRENT_ASK_CONFIG_SCHEMA_VERSION, migrateAskConfig } from "../src/config/migrate.ts";

const INVALID_CONFIG_PATTERN = /Config was invalid or unsupported/;
const KEYMAPS_NOTICE_PATTERN = /Using default ask keymaps/;

const currentConfigFile = {
  schemaVersion: CURRENT_ASK_CONFIG_SCHEMA_VERSION,
  behaviour: DEFAULT_ASK_CONFIG.behaviour,
  keymaps: DEFAULT_ASK_CONFIG.keymaps,
};

test("files written before the collapse key existed keep every binding they have", () => {
  const { keymaps } = DEFAULT_ASK_CONFIG;
  const { collapse: _collapse, ...global } = keymaps.global;
  const load = (changed: object) =>
    migrateAskConfig({
      ...currentConfigFile,
      keymaps: { ...keymaps, global, ...changed },
    });

  const untouched = load({});
  assert.equal(untouched.notice, undefined);
  assert.deepEqual(untouched.config.keymaps, keymaps);

  const main = { ...keymaps.main, optionNote: ["ctrl+]"] };
  const taken = load({ main });
  assert.equal(taken.notice, undefined);
  assert.deepEqual(taken.config.keymaps.main.optionNote, ["ctrl+]"]);
  assert.deepEqual(taken.config.keymaps.global.collapse, []);
});

test("an empty collapse binding turns collapsing off, and a duplicate one is refused", () => {
  const { keymaps } = DEFAULT_ASK_CONFIG;
  const load = (collapse: string[]) =>
    migrateAskConfig({
      ...currentConfigFile,
      keymaps: { ...keymaps, global: { ...keymaps.global, collapse } },
    });

  const off = load([]);
  assert.equal(off.notice, undefined);
  assert.deepEqual(off.config.keymaps.global.collapse, []);

  assert.deepEqual(load(["alt+z"]).config.keymaps.global.collapse, ["alt+z"]);
  assert.match(load(["n"]).notice ?? "", KEYMAPS_NOTICE_PATTERN);
});

test("config migration maps previous-version config files into current shape", () => {
  const legacyKeymaps = {
    cancel: "q",
    confirm: "ctrl+k",
    dismiss: "ctrl+d",
    optionNote: "x",
    questionNote: "shift+x",
    toggle: "ctrl+t",
  };
  const cases = [
    {
      name: "v1",
      raw: {
        schemaVersion: 1,
        behaviour: DEFAULT_ASK_CONFIG.behaviour,
        keymaps: legacyKeymaps,
      },
    },
    {
      name: "v2",
      raw: {
        schemaVersion: 2,
        answer: DEFAULT_ASK_CONFIG.answer,
        behaviour: DEFAULT_ASK_CONFIG.behaviour,
        keymaps: legacyKeymaps,
      },
    },
    {
      name: "v3",
      raw: {
        schemaVersion: 3,
        answer: DEFAULT_ASK_CONFIG.answer,
        behaviour: DEFAULT_ASK_CONFIG.behaviour,
        keymaps: legacyKeymaps,
        notifications: DEFAULT_ASK_CONFIG.notifications,
      },
    },
  ];

  for (const { name, raw } of cases) {
    const result = migrateAskConfig(raw);
    assert.equal(result.migrated, true, name);
    assert.deepEqual(result.config.keymaps.global.dismiss, ["ctrl+d"], name);
    assert.deepEqual(result.config.keymaps.main.cancel, ["q"], name);
    assert.deepEqual(result.config.keymaps.main.confirm, ["ctrl+k"], name);
    assert.deepEqual(result.config.keymaps.main.toggle, ["ctrl+t"], name);
    assert.deepEqual(result.config.keymaps.editor.submit, ["ctrl+k"], name);
    assert.deepEqual(result.config.keymaps.editor.close, ["q"], name);
    assert.deepEqual(result.config.keymaps.noteEditor.save, ["ctrl+k"], name);
    assert.deepEqual(result.config.keymaps.noteEditor.close, ["q"], name);
    assert.deepEqual(
      result.config.keymaps.settingsModal,
      DEFAULT_ASK_CONFIG.keymaps.settingsModal,
      name,
    );
  }
});

test("config migration adds v5 defaults to v4 configs", () => {
  const v4MainKeymaps = Object.fromEntries(
    Object.entries(DEFAULT_ASK_CONFIG.keymaps.main).filter(([key]) => key !== "changeQuestionType"),
  );
  const result = migrateAskConfig({
    schemaVersion: 4,
    answer: DEFAULT_ASK_CONFIG.answer,
    behaviour: {
      autoSubmitWhenAnsweredWithoutNotes: true,
      confirmDismissWhenDirty: true,
      doublePressReviewShortcuts: true,
      showFooterHints: false,
    },
    keymaps: {
      ...DEFAULT_ASK_CONFIG.keymaps,
      main: v4MainKeymaps,
    },
    notifications: DEFAULT_ASK_CONFIG.notifications,
  });

  assert.equal(result.migrated, true);
  assert.equal(result.config.behaviour.presentSingleAsMulti, false);
  assert.equal(result.config.behaviour.showFooterHints, false);
  assert.deepEqual(result.config.keymaps.main.changeQuestionType, ["t"]);
});

test("config migration framework rejects unsupported future schema versions", () => {
  assert.throws(
    () =>
      migrateAskConfig({
        ...currentConfigFile,
        schemaVersion: CURRENT_ASK_CONFIG_SCHEMA_VERSION + 1,
      }),
    INVALID_CONFIG_PATTERN,
  );
});

test("config migration framework rejects unversioned config files", () => {
  assert.throws(
    () =>
      migrateAskConfig({
        behaviour: DEFAULT_ASK_CONFIG.behaviour,
        keymaps: DEFAULT_ASK_CONFIG.keymaps,
      }),
    INVALID_CONFIG_PATTERN,
  );
});
