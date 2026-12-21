import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDetector, type Detector } from "./vendor/lmfpd-sdk/index.js";

export const SDK_VERSION = "0.4.0";
const directory = fileURLToPath(new URL("./data/dubias/", import.meta.url));
const digests = {
  "unified_bank.json": "55d4335e7fc9c78ef7d7b8f253f15195d7eb29cdb6999793422d72926feffa38",
  "shared_detector.bin": "fcb574e118f6ed1a5d60594284125d9fa9c69ff1dc286b7b94fd7bf162646fd2",
};

export async function loadLocalDetector(source: string): Promise<Detector> {
  for (const [name, digest] of Object.entries(digests)) {
    const bytes = await readFile(join(source, name));
    const content = name.endsWith(".json")
      ? bytes.toString("utf8").replaceAll("\r\n", "\n")
      : bytes;
    if (createHash("sha256").update(content).digest("hex") !== digest)
      throw new Error("Invalid Dubias reference file: " + name);
  }
  // A single filesystem path bypasses both the SDK cache and its network refresh.
  return loadDetector({ source });
}

let detector: Detector | undefined;
export async function getDetector(): Promise<Detector> {
  return (detector ??= await loadLocalDetector(directory));
}
