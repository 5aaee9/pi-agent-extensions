import { describe, expect, it } from "vitest";

import { CONTROL, send, status, until, useClientPlane } from "./client-support.ts";
import { finish, sleep, stream } from "./replies.ts";

const plane = useClientPlane();

const liveSpeed = (line: string): number => Number(/speed=(\d+\.\d)/.exec(line)?.[1]);
const averageSpeed = (line: string): number => Number(/speed=.*?avg (\d+\.\d)/.exec(line)?.[1]);

describe("status line", () => {
  it("waits, streams at the paced speed and settles on the average", async () => {
    const page = await plane().openSession(
      async (exchange) => {
        await sleep(1500);
        await stream(exchange, "content", 50, 5, 100);
        finish(exchange, 250);
      },
      async (exchange) => {
        await sleep(1500);
        await stream(exchange, "content", 50, 5, 100);
        finish(exchange, 250);
      },
    );
    expect(await status(page)).toBe("");

    await send(page, "First");
    await until(page, /^busy\|speed=– tok\/s\|ttft=TTFT \d\.\ds$/);
    const streaming = await until(
      page,
      /^busy\|speed=\d+\.\d tok\/s\|ttft=TTFT \d\.\ds\|output=\d+$/,
    );
    expect(liveSpeed(streaming)).toBeGreaterThan(40);
    expect(liveSpeed(streaming)).toBeLessThan(60);
    const idle = await until(
      page,
      /^completed\|speed=avg \d+\.\d tok\/s\|ttft=TTFT avg \d\.\ds\|turns=1 turn · \d+\.\ds\|requests=1\|output=250$/,
    );
    expect(averageSpeed(idle)).toBeGreaterThan(40);
    expect(averageSpeed(idle)).toBeLessThan(60);
    // The endpoint waits 1.5 s before its first token.
    expect(Number(/TTFT avg (\d\.\d)s/.exec(idle)?.[1])).toBeGreaterThanOrEqual(1.5);

    await send(page, "Second");
    await until(page, /^busy\|speed=– tok\/s avg \d+\.\d\|ttft=TTFT \d\.\ds avg \d\.\ds$/);
    await until(
      page,
      /speed=\d+\.\d tok\/s avg \d+\.\d\|ttft=TTFT \d\.\ds avg \d\.\ds\|output=\d+$/,
    );
    await expect(
      page.locator(`${CONTROL} [data-field=speed] [data-tone]`).getAttribute("data-tone"),
    ).resolves.toBe("good");
    await until(page, /\|turns=2 turns · \d+\.\ds\|requests=2\|output=500$/);
  }, 120_000);

  it("counts streamed thinking", async () => {
    const page = await plane().openSession(async (exchange) => {
      await stream(exchange, "reasoning_content", 40, 10, 100);
      await stream(exchange, "content", 20, 5, 100);
      finish(exchange, 500);
    });
    await send(page, "Think");
    const thinking = await until(
      page,
      /speed=\d+\.\d tok\/s\|ttft=TTFT \d\.\ds\|thinking=\d+ · \d\.\ds$/,
    );
    expect(liveSpeed(thinking)).toBeGreaterThan(80);
    expect(liveSpeed(thinking)).toBeLessThan(125);
    await until(page, /\|output=\d+\|thinking=\d+ · \d\.\ds$/);
    const idle = await until(page, /^completed.*\|thinking=\d+$/);
    expect(averageSpeed(idle)).toBeGreaterThan(70);
    expect(averageSpeed(idle)).toBeLessThan(90);
  }, 120_000);

  it("shows the turn's progress while a tool runs and numbers the next request", async () => {
    // The pinned host exposes a shell tool per platform: pwsh on Windows, bash elsewhere.
    const shell =
      process.platform === "win32"
        ? { name: "pwsh", arguments: { command: "Start-Sleep -Seconds 3", description: "Wait" } }
        : { name: "bash", arguments: { command: "sleep 3", description: "Wait" } };
    const page = await plane().openSession(
      async (exchange) => {
        await stream(exchange, "content", 20, 5, 100);
        exchange.chunk({
          tool_calls: [
            {
              index: 0,
              id: "call_1",
              type: "function",
              function: { name: shell.name, arguments: JSON.stringify(shell.arguments) },
            },
          ],
        });
        finish(exchange, 110, "tool_calls");
      },
      async (exchange) => {
        await sleep(1500);
        await stream(exchange, "content", 5, 5, 100);
        finish(exchange, 25);
      },
    );
    await send(page, "Run a tool");
    const tool = await until(
      page,
      /^busy\|speed=avg \d+\.\d tok\/s\|ttft=TTFT avg \d\.\ds\|elapsed=\d+\.\ds\|requests=1\|output=110$/,
    );
    expect(averageSpeed(tool)).toBeGreaterThan(40);
    expect(averageSpeed(tool)).toBeLessThan(60);
    await until(
      page,
      /^busy\|speed=– tok\/s avg \d+\.\d\|ttft=TTFT \d\.\ds avg \d\.\ds\|requests=2$/,
    );
    await until(page, /^completed.*\|turns=1 turn · \d+\.\ds\|requests=2\|output=135$/);
  }, 120_000);

  it("shows burst throughput for a reply in one piece", async () => {
    const page = await plane().openSession(async (exchange) => {
      await sleep(2000);
      exchange.chunk({ content: "word ".repeat(400) });
      finish(exchange, 400);
    });
    await send(page, "Burst");
    const line = await until(page, /^completed\|speed=avg burst .*\|ttft=TTFT avg \d\.\ds/);
    // 400 tokens in a little over two seconds.
    const throughput = Number(/burst (\d+\.\d)/.exec(line)?.[1]);
    expect(throughput).toBeGreaterThan(100);
    expect(throughput).toBeLessThanOrEqual(200);
  }, 120_000);

  it("shows throughput for an unrated reply that is not a burst", async () => {
    const page = await plane().openSession(async (exchange) => {
      await sleep(1000);
      exchange.chunk({ content: "word ".repeat(100) });
      await sleep(200);
      exchange.chunk({ content: "word ".repeat(100) });
      await sleep(200);
      exchange.chunk({ content: "word ".repeat(100) });
      finish(exchange, 300);
    });
    await send(page, "Sparse");
    const line = await until(page, /^completed\|speed=avg burst .*\|ttft=TTFT avg \d\.\ds/);
    const throughput = Number(/burst (\d+\.\d)/.exec(line)?.[1]);
    expect(throughput).toBeGreaterThan(150);
    expect(throughput).toBeLessThan(260);
    await page.locator(`${CONTROL} button`).click();
    const dialog = page.getByRole("dialog", { name: "Speed and latency" });
    expect(await dialog.innerText()).toContain("Throughput");
  }, 120_000);

  it("resumes after a reload and marks a stopped turn", async () => {
    const page = await plane().openSession(async (exchange) => {
      await Promise.race([stream(exchange, "content", 600, 5, 100), exchange.closed]);
    });
    await send(page, "Keep going");
    await until(page, /speed=\d+\.\d tok\/s/);
    const url = page.url();
    await page.reload();
    await page.waitForURL(url);
    const resumed = await until(page, /speed=\d+\.\d tok\/s\|ttft=TTFT \d\.\ds\|output=\d+$/, 5000);
    expect(liveSpeed(resumed)).toBeGreaterThan(40);
    await page.getByRole("button", { name: /stop/iu }).first().click({ timeout: 10_000 });
    await until(page, /^stopped\|speed=– tok\/s\|ttft=TTFT –\|turns=1 turn/);
  }, 120_000);
});
