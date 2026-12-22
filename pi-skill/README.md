# @indexyz/pi-skill

Codex-style `$skill-name` invocation anywhere in a pi prompt.

Pi expands skills only through the `/skill:name` command at the start of a message. This extension lets you reference loaded skills inline, while rendering every referenced skill as its own native, collapsible block:

```text
[skill] code-review (… to expand)

使用 $code-review 这个 skill review 代码
```

The model receives the same XML block Pi uses for `/skill:name`, as a separate context message before the original prompt:

```xml
<skill name="code-review" location="/path/to/code-review/SKILL.md">
References are relative to /path/to/code-review.

…skill instructions…
</skill>

使用 $code-review 这个 skill review 代码
```

## Install

```bash
pi install npm:@indexyz/pi-skill
```

Releases are published to npm as `@indexyz/pi-skill`; each release is tagged `@indexyz/pi-skill@<version>`.

To try a repository checkout (after `npm install` at the repository root):

```bash
pi -e ./pi-skill/index.ts
```

## Usage

Type `$` followed by a skill name anywhere in your prompt:

```text
$code-review                          # whole prompt is the skill
请先 $code-review 一下最近的改动       # inline, mid-sentence
对比 $code-review 和 $simplify-codebase 两份检查清单
```

Typing `$` at the start of a token (line start or after whitespace) opens an
autocomplete popup listing every loaded skill with its description, just like
`/skill:` completion. Suggestions fuzzy-match on the skill name.

- Works with every skill pi has loaded: global (`~/.pi/agent/skills`, `~/.agents/skills`), project (`.pi/skills`, `.agents/skills`), package, settings, and `--skill` paths — including skills marked `disable-model-invocation`, which never appear in the system prompt.
- Every distinct referenced skill gets its own native `[skill] name` block; use Pi's tool-output expansion key to reveal the full instructions.
- Each context message uses the same `<skill name="…" location="…">` format pi emits for `/skill:name`, so relative references inside the skill keep working.
- The original user prompt stays readable instead of being replaced by the full skill bodies.
- A token that matches no loaded skill is left untouched, so `$HOME` or `$9.99` in prose is safe.
- A `$name` inside Markdown code, fenced or in backticks, does not invoke a skill, so pasted shell or PHP never loads a skill whose name matches a variable. Indented text without a fence counts as prose.
- `$$name` does not invoke a skill, and the model receives `$$name` with both dollar signs.
- While the model is answering, the block travels inside your queued message, as Pi does for `/skill:`, so it arrives with your words rather than in a model turn of its own. With several skills queued in one message, the terminal collapses only the first.

## Development

Verified against Pi 1.11.0.

```bash
npm install
npm run check --workspace @indexyz/pi-skill
```

## License

MIT
