import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** A use counts half as much after this long, so old habits give way to current ones. */
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
/** Below this a skill has not been used for about three months; its entry is dropped. */
const MIN_SCORE = 0.01;

/** The decayed number of uses of one skill, as it stood at `at`. */
interface Use {
  score: number;
  at: number;
}

function isUse(value: unknown): value is Use {
  if (typeof value !== "object" || value === null) return false;
  const { score, at } = value as Partial<Use>;
  return Number.isFinite(score) && Number.isFinite(at);
}

/** How often each skill was used lately, shared by every Pi process through one file. */
export class SkillUsage {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** Scores by skill name, decayed to `now`. A missing or unreadable file means no history. */
  async scores(now = Date.now()): Promise<Map<string, number>> {
    let skills: unknown;
    try {
      skills = (JSON.parse(await readFile(this.#path, "utf-8")) as { skills?: unknown }).skills;
    } catch {
      return new Map();
    }
    const scores = new Map<string, number>();
    for (const [name, use] of Object.entries(skills ?? {})) {
      if (!isUse(use)) continue;
      const age = Math.max(0, now - use.at);
      scores.set(name, use.score * 0.5 ** (age / HALF_LIFE_MS));
    }
    return scores;
  }

  /** Counts one use of each skill. The file is read again first, to keep other processes' counts. */
  async record(names: Iterable<string>, now = Date.now()): Promise<void> {
    const scores = await this.scores(now);
    for (const name of names) scores.set(name, (scores.get(name) ?? 0) + 1);
    const skills = Object.fromEntries(
      [...scores]
        .filter(([, score]) => score >= MIN_SCORE)
        .map(([name, score]): [string, Use] => [name, { score, at: now }]),
    );
    const temporary = `${this.#path}.${randomUUID()}.tmp`;
    await mkdir(dirname(this.#path), { recursive: true });
    try {
      // Renaming swaps the content in one step, so no other process reads half a file.
      await writeFile(temporary, `${JSON.stringify({ skills }, null, 2)}\n`, "utf-8");
      await rename(temporary, this.#path);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }
}
