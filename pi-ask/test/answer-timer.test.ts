import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";
import { startAnswerTimer } from "../src/ui/answer-timer.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("the countdown shows for the last minute and then expires once", () => {
  const onExpire = vi.fn<() => void>();
  const timer = startAnswerTimer({ seconds: 120, onExpire, onTick: () => {} });
  vi.advanceTimersByTime(59_000);
  assert.equal(timer.notice(), undefined);
  vi.advanceTimersByTime(1000);
  assert.match(timer.notice() ?? "", /in 1m\. Press any key/);
  vi.advanceTimersByTime(18_000);
  assert.match(timer.notice() ?? "", /in 42s\./);
  vi.advanceTimersByTime(41_999);
  assert.equal(onExpire.mock.calls.length, 0);
  vi.advanceTimersByTime(60_000);
  assert.equal(onExpire.mock.calls.length, 1);
});

test("a stopped timer and a timeout of 0 never expire", () => {
  const onExpire = vi.fn<() => void>();
  const stopped = startAnswerTimer({ seconds: 30, onExpire, onTick: () => {} });
  startAnswerTimer({ seconds: 0, onExpire, onTick: () => {} });
  vi.advanceTimersByTime(10_000);
  stopped.stop();
  assert.equal(stopped.notice(), undefined);
  vi.advanceTimersByTime(100_000);
  assert.equal(onExpire.mock.calls.length, 0);
});
