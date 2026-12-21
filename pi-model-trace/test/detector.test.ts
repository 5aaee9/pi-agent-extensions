import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getDetector, loadLocalDetector } from "../detector.ts";
import { formatReport } from "../report.ts";
import { answers } from "./answers.ts";

const inputs = answers.map((text) => ({ text, expected_count: 300 }));
const probes = inputs.map((input) => ({ ...input, count: 292, elapsedMs: 520, retried: false }));
const totals = { tokens: 930, cost: 0.00183 };

describe("packaged Dubias detector", () => {
  it("scores real replies locally at both length limits and reuses the loaded detector", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      throw new Error("unexpected network");
    });
    vi.stubGlobal("fetch", fetch);
    for (const expected_count of [292, 332]) {
      const detector = await getDetector();
      const result = detector.analyze(answers.map((text) => ({ text, expected_count })));
      expect(result.decision).toBe("scored");
      expect(result.prediction).toBe("claude-haiku-4.5");
      expect(result.probability).toBeGreaterThan(0.9);
      expect(result.results).toHaveLength(84);
      expect(await getDetector()).toBe(detector);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fails closed for missing, mismatched or corrupt local files", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      throw new Error("unexpected network");
    });
    vi.stubGlobal("fetch", fetch);
    const dir = await mkdtemp(join(tmpdir(), "dubias-"));
    try {
      await expect(loadLocalDetector(dir)).rejects.toThrow("unified_bank.json");
      const bank = join(dir, "unified_bank.json");
      await writeFile(bank, '{"models":[]}');
      await expect(loadLocalDetector(dir)).rejects.toThrow("unified_bank.json");
      await copyFile(new URL("../data/dubias/unified_bank.json", import.meta.url), bank);
      await writeFile(join(dir, "shared_detector.bin"), "invalid");
      await expect(loadLocalDetector(dir)).rejects.toThrow("shared_detector.bin");
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("does not attribute rejected sequences or unavailable replies", async () => {
    const detector = await getDetector();
    for (const [text, decision] of [
      ["", "unscorable"],
      ["1, ".repeat(292), "not_model"],
    ]) {
      const result = detector.analyze(inputs.map((input) => ({ ...input, text })));
      const entry = formatReport(result, probes, totals, "test", 1, detector.builtAt);
      expect(entry.decision).toBe(decision);
      expect(entry.report).not.toMatch(/归因结果|候选模型|%/);
      expect(entry.report).toContain(text ? "序列检查：异常" : "有效样本不足");
    }
  });
  it("shows only scores for partial evidence or missing calibration", async () => {
    const detector = await getDetector();
    const partial = detector.analyze([inputs[0], { text: "", expected_count: 300 }, inputs[2]]);
    expect(partial.decision).toBe("partial");
    const full = detector.analyze(inputs);
    for (const a of [
      partial,
      { ...full, probability: null, probability_status: "unavailable" as const },
    ]) {
      const { report } = formatReport(a, probes, totals, "test", 1, detector.builtAt);
      expect(report).toContain("分数");
      expect(report).not.toContain("%");
    }
  });
  it("groups every candidate before limiting display, keeping the top model distinct", async () => {
    const detector = await getDetector();
    const result = detector.analyze(inputs);
    result.results = [0.3, 0.15, 0.13, 0.12, 0.11, 0.1, 0.09].map((probability, i) => ({
      ...result.results[i],
      family: i ? "b" : "a",
      family_name: i ? "Beta" : "Alpha",
      probability,
    }));
    const { report } = formatReport(
      { ...result, family_prediction_name: "Alpha" },
      probes,
      totals,
      "test",
      1.2,
      detector.builtAt,
    );
    expect(report).toContain("所属家族：Alpha");
    expect(report).toContain("累计概率最高家族：Beta 70.0%");
    expect(report).toContain("家族内 21.4%");
    expect(report).toContain("1.2s");
    expect(report).toContain("$0.001830");
    expect(report).toContain(detector.builtAt);
  });
});
