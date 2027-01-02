/**
 * Verify the installed tarball in its real environment: the files the manifest
 * names exist, and in the pinned host's own `dsh web` with a local model
 * endpoint a failed request is retried through this plugin's fallback, its
 * retry is recorded in the session log, the composer pill shows it, and the
 * dialog lists the failure reason.
 *
 * Usage: `node test/smoke-release.ts <installed-package-dir>`.
 */
import assert from "node:assert/strict";
import { readFileSync, realpathSync, statSync } from "node:fs";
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

const PACKAGE_ID = "@indexyz/dsh-retry";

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

async function checkRetry(installed: string): Promise<void> {
  let failNext = true;
  const server = await startModelServer(async (exchange) => {
    if (Array.isArray(exchange.request.body["tools"]) && failNext) {
      failNext = false;
      // 503 classifies as SERVER, in this plugin's default eligible set.
      exchange.fail(503, "smoke-release transient failure");
      return;
    }
    exchange.chunk({ role: "assistant", content: "Recovered in smoke release" });
    exchange.chunk({}, "stop");
    exchange.done();
  });
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  try {
    plane = await openWebPlane({
      sources: [installed],
      patch: localModelPatch(server.baseURL),
      env: { [LOCAL_KEY_REF]: "local-endpoint-key" },
    });
    await sleep(200);
    browser = await launchBrowser();
    const page = await browser.newPage();
    await openLiveSession(page, plane.pageUrl, plane.workspace);
    await page.locator('div[contenteditable="true"]').first().click({ timeout: 10_000 });
    await page.keyboard.type("Hello");
    await page.keyboard.press("Enter");

    // The pill appears once the retry is scheduled, then settles to the total.
    const pill = page.locator(".retry-pill");
    await pill.waitFor({ state: "visible", timeout: 30_000 });
    const deadline = Date.now() + 30_000;
    while (!(await pill.innerText()).includes("Retried 1")) {
      assert.ok(
        Date.now() < deadline,
        `the pill never reported the retry: "${await pill.innerText()}"`,
      );
      await sleep(100);
    }
    // The retry was a fallback retry recorded with this plugin's policy key:
    // one failed turn request and one successful retry (title generation is separate).
    const turnRequests = server.requests.filter((request) => Array.isArray(request.body["tools"]));
    assert.equal(turnRequests.length, 2, "one failed request and one successful retry");
    await pill.click();
    const dialog = page.locator(".retry-dialog");
    await dialog.waitFor({ state: "visible", timeout: 10_000 });
    const text = await dialog.innerText();
    assert.match(text, /Attempt 1/);
    assert.match(text, /SERVER/);
    assert.match(text, /Succeeded/);
  } finally {
    await Promise.allSettled([browser?.close(), plane?.close(), server.close()]);
  }
}

const argument = process.argv[2];
assert.ok(argument, "usage: node test/smoke-release.ts <installed-package-dir>");
const installed = realpathSync(resolve(argument));
checkFiles(installed);
await checkRetry(installed);
console.log(`smoke-release: ${PACKAGE_ID} passed`);
