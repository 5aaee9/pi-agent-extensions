import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  getAgentDir,
  parseSkillBlock,
  SkillInvocationMessageComponent,
  stripFrontmatter,
  type ExtensionAPI,
  type ExtensionContext,
  type SlashCommandInfo,
} from "@earendil-works/pi-coding-agent";
import {
  fuzzyFilter,
  type AutocompleteItem,
  type AutocompleteProvider,
} from "@earendil-works/pi-tui";
import { codeRanges } from "./code-ranges.ts";
import { SkillUsage } from "./usage.ts";

export interface SkillRef {
  name: string;
  filePath: string;
  baseDir: string;
  description?: string;
}

export const SKILL_MESSAGE_TYPE = "skill";

/** `$skill-name` tokens excluding `$$name`; tokens in Markdown code are skipped separately. */
const SKILL_TOKEN_PATTERN = /(?<!\$)\$([a-z0-9]+(?:-[a-z0-9]+)*)/g;
/** Pi's own command for a skill, which it expands after the `input` event. */
const SKILL_COMMAND_PATTERN = /^\/skill:(\S+)/;
/** Token before cursor opening `$skill` completion: `$` at line start or after whitespace. */
const SKILL_COMPLETION_PATTERN = /(?:^|\s)\$([a-z0-9-]*)$/;
const MAX_SUGGESTIONS = 20;
const SKILL_COMPLETION = Symbol("skillCompletion");

type SkillCompletionItem = AutocompleteItem & { [SKILL_COMPLETION]: string };
type BlockCache = Map<string, { sig: string; text: string }>;

const blockCaches = new WeakMap<ReadonlyMap<string, SkillRef>, BlockCache>();

/** Loaded skills register as `skill:<name>` slash commands; their sourceInfo points at SKILL.md. */
export function skillsFromCommands(commands: readonly SlashCommandInfo[]): Map<string, SkillRef> {
  const skills = new Map<string, SkillRef>();
  for (const { source, sourceInfo, name: rawName, description } of commands) {
    const filePath = sourceInfo.path;
    if (source !== "skill" || !filePath) continue;
    const name = rawName.startsWith("skill:") ? rawName.slice(6) : rawName;
    skills.set(name, { name, filePath, baseDir: dirname(filePath), description });
  }
  return skills;
}

async function readSkillBlock(skill: SkillRef, cache: BlockCache): Promise<string | undefined> {
  try {
    const info = await stat(skill.filePath, { bigint: true });
    const sig = `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}:${skill.name}:${skill.baseDir}`;
    const cached = cache.get(skill.filePath);
    if (cached?.sig === sig) return cached.text;
    const body = stripFrontmatter(await readFile(skill.filePath, "utf-8")).trim();
    const text = `<skill name="${skill.name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${body}\n</skill>`;
    cache.set(skill.filePath, { sig, text });
    return text;
  } catch {
    cache.delete(skill.filePath);
    return undefined;
  }
}

/** Resolve `$skill-name` tokens into `<skill>` blocks once per skill in first-reference order. */
export async function expandSkillTokens(
  text: string,
  skills: ReadonlyMap<string, SkillRef>,
): Promise<{
  expanded: string[];
  failed: string[];
  blocks: Array<{ name: string; text: string }>;
}> {
  if (!skills.size || !text.includes("$")) return { expanded: [], failed: [], blocks: [] };

  const code = codeRanges(text);
  const matched = new Map<string, SkillRef>();
  for (const { 1: name, index } of text.matchAll(SKILL_TOKEN_PATTERN)) {
    const skill = skills.get(name);
    if (!skill || matched.has(skill.name)) continue;
    if (code.some(([start, end]) => index >= start && index < end)) continue;
    matched.set(skill.name, skill);
  }
  if (!matched.size) return { expanded: [], failed: [], blocks: [] };

  let cache = blockCaches.get(skills);
  if (!cache) blockCaches.set(skills, (cache = new Map()));
  const refs = [...matched.values()];
  const reads = await Promise.all(refs.map((skill) => readSkillBlock(skill, cache)));
  const expanded: string[] = [];
  const failed: string[] = [];
  const blocks: Array<{ name: string; text: string }> = [];
  for (let i = 0; i < refs.length; i++) {
    const blockText = reads[i];
    const { name } = refs[i];
    if (blockText === undefined) failed.push(name);
    else {
      expanded.push(name);
      blocks.push({ name, text: blockText });
    }
  }
  return { expanded, failed, blocks };
}

/** @param getScores - how much each skill was used lately; higher scores are offered first. */
export function createSkillAutocompleteProvider(
  current: AutocompleteProvider,
  getSkills: () => ReadonlyMap<string, SkillRef>,
  getScores: () => Promise<ReadonlyMap<string, number>>,
): AutocompleteProvider {
  let cachedMap: ReadonlyMap<string, SkillRef> | undefined;
  let cachedItems: SkillCompletionItem[] = [];

  return {
    triggerCharacters: ["$"],

    async getSuggestions(lines, cursorLine, cursorCol, options) {
      const before = (lines[cursorLine] ?? "").slice(0, cursorCol);
      const match =
        !options.signal.aborted && before.includes("$")
          ? SKILL_COMPLETION_PATTERN.exec(before)
          : null;
      const skills = match ? getSkills() : undefined;
      if (match && skills?.size) {
        if (skills !== cachedMap) {
          cachedMap = skills;
          cachedItems = Array.from(skills.values(), ({ name, description }) => {
            const token = `$${name}`;
            return { [SKILL_COMPLETION]: name, value: token, label: token, description };
          });
        }
        const query = match[1];
        const scores = await getScores();
        const scoreOf = (item: SkillCompletionItem) => scores.get(item[SKILL_COMPLETION]) ?? 0;
        // Both sorts are stable: unused skills keep Pi's order, and equal matches keep this one.
        const ranked = cachedItems.toSorted((a, b) => scoreOf(b) - scoreOf(a));
        const matched = fuzzyFilter(ranked, query, (item) => item[SKILL_COMPLETION]);
        if (matched.length)
          return { prefix: `$${query}`, items: matched.slice(0, MAX_SUGGESTIONS) };
      }
      return current.getSuggestions(lines, cursorLine, cursorCol, options);
    },

    applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
      if (!(SKILL_COMPLETION in item)) {
        return current.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
      }
      const line = lines[cursorLine] ?? "";
      const prefixStart = cursorCol - prefix.length;
      const afterCursor = line.slice(cursorCol);
      // Add a separating space only when one isn't already after the cursor.
      const inserted = /^\s/.test(afterCursor) ? item.value : `${item.value} `;
      const newLines = [...lines];
      newLines[cursorLine] = line.slice(0, prefixStart) + inserted + afterCursor;
      return { lines: newLines, cursorLine, cursorCol: prefixStart + inserted.length };
    },

    shouldTriggerFileCompletion: (lines, cursorLine, cursorCol) =>
      current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true,
  };
}

export default function piSkill(pi: ExtensionAPI) {
  let cachedSkills: Map<string, SkillRef> | undefined;
  const getSkills = (): Map<string, SkillRef> =>
    (cachedSkills ??= skillsFromCommands(pi.getCommands()));
  const invalidate = (): void => {
    cachedSkills = undefined;
  };
  const usage = new SkillUsage(join(getAgentDir(), "pi-skill-usage.json"));
  let saveFailed = false;
  const recordUse = async (names: Iterable<string>, ctx: ExtensionContext): Promise<void> => {
    try {
      await usage.record(names);
    } catch (error) {
      // The order of suggestions is a convenience, so say it once and send the prompt anyway.
      if (!saveFailed) ctx.ui.notify(`Failed to save skill usage: ${String(error)}`, "warning");
      saveFailed = true;
    }
  };

  pi.registerMessageRenderer(SKILL_MESSAGE_TYPE, ({ content }, { expanded, outputPad }) => {
    const text =
      typeof content === "string"
        ? content
        : content.reduce((acc, part) => (part.type === "text" ? acc + part.text : acc), "");
    const block = parseSkillBlock(text);
    if (!block) return undefined;
    const component = new SkillInvocationMessageComponent(block, undefined, outputPad);
    component.setExpanded(expanded);
    return component;
  });

  pi.on("session_start", (_event, ctx) => {
    invalidate();
    ctx.ui.addAutocompleteProvider((current) =>
      createSkillAutocompleteProvider(current, getSkills, () => usage.scores()),
    );
  });
  pi.on("resources_discover", invalidate);
  pi.on("session_shutdown", invalidate);

  pi.on("input", async ({ text, source, streamingBehavior }, ctx) => {
    const command = SKILL_COMMAND_PATTERN.exec(text)?.[1];
    if (command === undefined && !text.includes("$")) return;
    const skills = getSkills();
    if (!skills.size) return;

    const { blocks, expanded, failed } = await expandSkillTokens(text, skills);
    const used = new Set(expanded);
    if (command !== undefined && skills.has(command)) used.add(command);
    // Only what a person sends says which skills they reach for.
    if (used.size && source !== "extension") await recordUse(used, ctx);
    for (const name of failed) ctx.ui.notify(`Failed to read skill "${name}"`, "warning");
    if (!blocks.length) return;

    // Queued items are delivered one at a time, so inline the block ahead of the prompt like /skill:.
    if (streamingBehavior) {
      return {
        action: "transform",
        text: `${blocks.map((block) => block.text).join("\n\n")}\n\n${text}`,
      };
    }
    for (const { name, text: content } of blocks) {
      pi.sendMessage({ customType: SKILL_MESSAGE_TYPE, content, display: true, details: { name } });
    }
    return { action: "continue" };
  });
}
