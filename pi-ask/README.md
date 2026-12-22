# @indexyz/pi-ask

Structured clarification questions for Pi, based on [eko24ive/pi-ask](https://github.com/eko24ive/pi-ask) v1.2.0 (commit `49482b7e5d0d57be8af1db81f490f6e860792cfb`). The upstream MIT license is preserved.

## Install

```bash
pi install npm:@indexyz/pi-ask
```

For a repository checkout, after `npm install`:

```bash
pi -e ./pi-ask/index.ts
```

Tested against Pi 1.11.0. Releases use tags `@indexyz/pi-ask@<version>`.

## Usage

The agent calls `ask_user_question` to open tabbed single-select, multi-select, or preview questions. Each question supports a custom answer, question notes, and option notes. Review answers before submitting, request elaboration, or cancel. Unanswered questions do not block submission.

Press `Ctrl+]` to collapse the form to one line while you read the conversation behind it, and again to bring it back. Answers, notes, and an unfinished draft are kept. While the form is collapsed, it ignores every other key, so nothing can be answered or dismissed by accident. Change or turn off the key with [`keymaps.global.collapse`](docs/configuration.md#collapse-key).

Commands:

- `/answer`: extract questions from the latest completed assistant message using a configured model.
- `/answer:again`: reopen the latest extracted form on the current branch.
- `/ask:replay`: reopen the latest tool form on the current branch.
- `/ask-settings`: configure behavior and notifications; `?` opens the same settings while asking.

Unresolved tool forms can recover on session startup, resume, or fork. Non-TUI modes return a cancelled result rather than opening custom UI.

See [tool contract](docs/contract.md), [configuration](docs/configuration.md), and [local extension events](docs/remote-events.md) for detailed behavior.

## Configuration

Configuration lives at `~/.pi/agent/pi-ask.json`, or `<PI_CODING_AGENT_DIR>/pi-ask.json` when that variable is set. The file is created with defaults on first use. Upstream configuration paths are not read automatically. Existing schema versions migrate in memory without rewriting the file on load.

New configurations enable the `bell` notification channel. Explicit user channel selections are preserved. Terminal notifications are skipped when stdout is not a TTY. The retired `osc7501` channel is ignored when an existing configuration lists it. See [Program status](#program-status) for native host support.

## Program status

Pi 1.5.0 and newer support native [program status (OSC 7501)](https://www.superlogical.com/rex/docs/build/program-status). While the form is visible, pi-ask asks Pi to report `blocked` with `kind=question` and `Question waiting: <label or prompt>`. Pi restores its own status when the form closes.

Pi controls terminal detection and `PI_PROGRAM_STATUS` independently of notification settings. On hosts without native support, pi-ask does not send a status record.

The renamed tool does not register an `ask_user` alias. Do not load both forks together: commands and local event identifiers are shared with upstream.

## Development

```bash
npm run check --workspace @indexyz/pi-ask
npm run test:e2e -- --package @indexyz/pi-ask
```

## License

MIT; derived from eko24ive/pi-ask. See LICENSE.
