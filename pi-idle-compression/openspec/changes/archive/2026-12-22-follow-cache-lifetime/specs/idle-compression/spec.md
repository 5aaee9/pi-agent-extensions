## ADDED Requirements

### Requirement: Idle time can follow the prompt cache

With `idleMinutes` set to `"cache"`, the idle time SHALL be the prompt cache lifetime Pi's model catalog declares for the current model and the requested retention, or 50 minutes when none is declared. A cache refresh by Pi during the idle period SHALL restart the wait.

#### Scenario: Model with a declared lifetime

- **WHEN** a session is idle on a model whose cache lives five minutes
- **THEN** compaction runs after five idle minutes

#### Scenario: Pi refreshes the cache

- **WHEN** Pi refreshes the cached prompt during the idle period
- **THEN** the wait restarts from that refresh

### Requirement: Small contexts are skipped

When the idle time elapses and the context holds fewer tokens than `minContextTokens`, the extension SHALL NOT compact or notify. `minContextTokens` (non-negative number, default 20000) SHALL resolve through the same layers as `idleMinutes`, and `0` SHALL skip nothing.

#### Scenario: Short conversation

- **WHEN** the idle time elapses on a context below `minContextTokens`
- **THEN** no compaction happens and `/idle-compression` states the reason

## MODIFIED Requirements

### Requirement: Layered settings

The extension SHALL read `piIdleCompression` from user `settings.json` when it arms an idle period. `enabled` (boolean, default `true`), `idleMinutes` (positive number of minutes up to 35791, or `"cache"`; default 50) and `minContextTokens` SHALL each resolve from `models["provider/modelId"]`, then `providers["provider"]`, then the top level, then the default. An invalid value SHALL be reported as an error and SHALL leave the idle period unarmed.

#### Scenario: Model overrides provider and global

- **WHEN** settings set `idleMinutes` 50 at top level, 30 for provider `p`, and 10 for model `p/m`
- **THEN** a session on `p/m` compacts after 10 idle minutes and another model of `p` after 30

#### Scenario: Disabled for one model

- **WHEN** `models["p/m"].enabled` is `false`
- **THEN** sessions on `p/m` are never idle-compacted while other models still are

#### Scenario: Invalid setting

- **WHEN** `idleMinutes` is zero, negative, too large, or neither a number nor `"cache"`
- **THEN** an error notification names the setting and no idle compaction is armed
