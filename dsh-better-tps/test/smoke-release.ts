/**
 * Verify the installed tarball in its real environment: the files its manifest names
 * exist, and in the pinned host's own `dsh web` with a local model endpoint the
 * installed control measures a real reply and its record is stored.
 *
 * Usage: `node test/smoke-release.ts <installed-package-dir>`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Browser } from "playwright";

import { startModelServer } from "./model-server.ts";
import {
  launchBrowser,
  LOCAL_KEY_REF,
  localModelPatch,
  openLiveSession,
  openWebPlane,
  type WebPlane,
} from "./web-plane.ts";

const PACKAGE_ID = "@indexyz/dsh-better-tps";

interface Manifest {
  readonly name: string;
  readonly main: string;
  readonly types: string;
  readonly exports: Readonly<Record<string, string | Readonly<Record<string, string>>>>;
  readonly dsh: { readonly bundle: { readonly patch: string } };
}

function checkFiles(installed: string): void {
  const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8")) as Manifest;
  assert.equal(manifest.name, PACKAGE_ID, "installed package name");
  const exported = Object.values(manifest.exports).flatMap((target) =>
    typeof target === "string" ? [target] : Object.values(target),
  );
  for (const path of [manifest.main, manifest.types, manifest.dsh.bundle.patch, ...exported]) {
    assert.ok(statSync(join(installed, path)).isFile(), `${path} must be a file`);
  }
}

async function checkControl(installed: string): Promise<void> {
  const server = await startModelServer(async (exchange) => {
    for (let index = 0; index < 20; index += 1) {
      exchange.chunk({ content: "word ".repeat(5) });
      await sleep(100);
    }
    exchange.chunk({}, "stop");
    exchange.usage({ prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 });
    exchange.done();
  });
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  try {
    plane = await openWebPlane([installed], {
      patch: localModelPatch(server.baseURL),
      env: { [LOCAL_KEY_REF]: "local-endpoint-key" },
    });
    browser = await launchBrowser();
    const page = await browser.newPage();
    await openLiveSession(page, plane.pageUrl, plane.workspace);
    await page.locator('div[contenteditable="true"]').first().click({ timeout: 10_000 });
    await page.keyboard.type("Hello");
    await page.keyboard.press("Enter");

    const control = page.locator('[data-composer-stat="activity"]');
    await control.and(page.locator('[data-state="completed"]')).waitFor({ timeout: 30_000 });
    assert.equal(await control.count(), 1, "the built-in control must be replaced");
    const speed = (await control.locator("[data-field=speed]").textContent()) ?? "";
    const tps = Number(/\d+\.\d/.exec(speed)?.[0]);
    assert.ok(tps > 35 && tps < 65, `a reply paced at 50 tok/s was measured as "${speed}"`);

    const records = join(plane.home, "storages", "better_tps", "sessions");
    const deadline = Date.now() + 10_000;
    const stored = (): boolean => {
      try {
        return readdirSync(records).some((name) => name.endsWith(".json"));
      } catch {
        return false;
      }
    };
    while (!stored()) {
      assert.ok(Date.now() < deadline, "the turn's record was not stored");
      await sleep(100);
    }
  } finally {
    await Promise.allSettled([browser?.close(), plane?.close(), server.close()]);
  }
}

const argument = process.argv[2];
assert.ok(argument, "usage: node test/smoke-release.ts <installed-package-dir>");
const installed = realpathSync(resolve(argument));
checkFiles(installed);
await checkControl(installed);
console.log(`smoke-release: ${PACKAGE_ID} passed`);
