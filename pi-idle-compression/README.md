# @indexyz/pi-idle-compression

Compact a session's context automatically once it has sat idle. When Pi has
finished (no retry, compaction, or queued follow-up left) and no new input
arrives for the configured time — 50 minutes by default — the extension runs
Pi's native compaction once. A provider's prompt cache has usually expired by
the time you return, so the next prompt re-reads a summary instead of the whole
transcript.

## Install

```bash
pi install npm:@indexyz/pi-idle-compression
```

Releases are published to npm as `@indexyz/pi-idle-compression`; each release is tagged `@indexyz/pi-idle-compression@<version>`.

To try a repository checkout for one session (after `npm install` at the repository root):

```bash
pi -e ./pi-idle-compression/index.ts
```

## Usage

Nothing to do: install it and leave a session idle. You are notified when idle
compaction starts, completes, or fails.

```text
/idle-compression   # show the current model's idle time and the time left
```

The command only reports; it never writes settings or starts compaction, and
running it does not count as input. If you disable idle compression or change
the idle time during a countdown, the command shows both the unchanged
countdown and the setting for the next idle period.

## Settings

Configure it in your **user** `settings.json` (normally
`~/.pi/agent/settings.json`, respecting `PI_CODING_AGENT_DIR`) under
`piIdleCompression`. Every field is optional:

```json
{
  "piIdleCompression": {
    "enabled": true,
    "idleMinutes": 50,
    "providers": {
      "anthropic": { "idleMinutes": 4 },
      "ollama": { "enabled": false }
    },
    "models": {
      "openai/gpt-5": { "idleMinutes": 60 },
      "anthropic/claude-haiku-4-5": { "enabled": false }
    }
  }
}
```

| Field              | Type                | Default | Meaning                                                                                                                        |
| ------------------ | ------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `enabled`          | boolean             | `true`  | Whether idle compaction runs                                                                                                   |
| `idleMinutes`      | number or `"cache"` | `50`    | Minutes without input before compacting; fractions allowed, ≤ 35791. `"cache"` waits as long as the model's prompt cache lives |
| `minContextTokens` | number              | `20000` | Skip the idle period when the context is smaller than this; `0` never skips                                                    |

Each field is resolved separately: `models["provider/modelId"]`, then
`providers["provider"]`, then the top level, then the default. The model in
use when the idle period is armed decides; switching models while idle re-arms
with the new model's time, counted from the original idle start.

### Follow the prompt cache

A fixed time is a guess: some providers drop a cached prompt after five minutes,
others keep it for an hour. With `"idleMinutes": "cache"`, the extension uses the
lifetime Pi's model catalog declares for the model in use, for the retention Pi
requests (`PI_CACHE_RETENTION=long` or the default short one). Compaction then
runs once the cached transcript has expired. If Pi refreshes the cache while you
are idle, the wait restarts from that refresh. A model with no declared lifetime
uses 50 minutes.

```json
{
  "piIdleCompression": {
    "idleMinutes": "cache",
    "models": { "openai/gpt-5": { "idleMinutes": 60 } }
  }
}
```

### Skip small contexts

A short conversation costs little to read again, and summarizing it loses detail.
Below `minContextTokens` the idle period passes without compaction or a
notification; `/idle-compression` says why. The default equals Pi's default
`compaction.keepRecentTokens`, the part of a conversation Pi keeps verbatim.

Settings are read whenever an idle period is armed, so edits apply from the
next one without `/reload`. An invalid value is reported as an error and that
idle period is not armed. Project `.pi/settings.json` is not read.

## Behavior

- An idle period starts when Pi settles after a run, and when a session opens
  with an existing conversation (resume, `/reload`); for a reopened session the
  clock starts when it is opened.
- User input, a new agent run, or the start of any native compaction (for example
  `/compact`) ends the idle period, including a compaction that later fails or is
  cancelled. The next one starts when Pi settles again.
- Compaction happens at most once per idle period. It is skipped when Pi is not
  idle, messages are queued, the conversation is already compacted, or Pi has
  not measured the context since the last compaction.
- It uses Pi's native compaction (the same as `/compact`), including other
  extensions' `session_before_compact` hooks and native
  `compaction.keepRecentTokens`. It calls the model and consumes tokens. If you
  lower `minContextTokens`, a session Pi finds too small to compact is reported
  as a failed compaction.
- A prompt typed while idle compaction runs waits for it, as after `/compact`.
- The timer never keeps Pi running: print and RPC modes exit normally.

Pi's default `cacheWarming: "idle"` can pay to keep a cache warm for a while after
a run. `"idleMinutes": "cache"` takes those refreshes into account; a fixed number
of minutes does not, so a short one can replace a transcript whose cache Pi just
refreshed. This extension never changes Pi's warming policy.

## Development

```bash
npm install
npm run check --workspace @indexyz/pi-idle-compression
```

## License

MIT
