# prompt-replacements Specification

## Purpose

Lets a custom provider replace chosen literal text in a matching model's outgoing leading system prompt across all four supported APIs without changing the rest of the prompt or request payload.

## ADDED Requirements

### Requirement: Replacements are optional per provider

A provider entry MAY omit `promptReplacements` (and its snake_case alias `prompt_replacements`). When the field is omitted or an empty array, that provider's requests SHALL be sent unchanged.

#### Scenario: The field is omitted

- **WHEN** a provider entry has neither `promptReplacements` nor `prompt_replacements`
- **THEN** a request for any of its models keeps its original system prompt

#### Scenario: The list is empty

- **WHEN** `promptReplacements` is `[]`
- **THEN** requests for that provider are sent unchanged

#### Scenario: Snake case alias is accepted

- **WHEN** a provider entry configures `prompt_replacements` without `promptReplacements`
- **THEN** those rules apply the same way as `promptReplacements`

### Requirement: A rule names models by ID or wildcard

Each rule's `models` list SHALL accept exact model IDs and patterns in which `*` matches any sequence of characters, including none. Every other character SHALL match itself literally. A pattern SHALL match the whole model ID, comparison SHALL be case-sensitive, and a rule SHALL match when any of its patterns matches.

#### Scenario: A family wildcard

- **WHEN** `models` contains `gemini-*`
- **THEN** the rule matches `gemini-2.5-pro` and does not match `gemini` or `my-gemini-2.5-pro`

#### Scenario: An exact ID with regex metacharacters

- **WHEN** `models` contains `gpt-5.4`
- **THEN** the rule matches `gpt-5.4` and does not match `gpt-5.4-mini` or `gpt-5X4`

#### Scenario: A star matches every model of the provider

- **WHEN** `models` contains `*`
- **THEN** the rule matches every model ID of that provider

### Requirement: Patterns follow model ID limits

Each pattern SHALL be a non-empty string of at most 256 characters, with no leading or trailing whitespace and no control characters.

#### Scenario: A blank pattern

- **WHEN** `models` contains `""`
- **THEN** loading fails with an error that names the provider and `promptReplacements`

#### Scenario: Surrounding whitespace

- **WHEN** `models` contains ` gemini-*`
- **THEN** loading fails with an error that names the provider and `promptReplacements`

### Requirement: A rule applies only to its provider and model

The extension SHALL apply a rule only when the current model belongs to the provider that declares the rule and the model ID matches that rule. A request whose `model` field is not the current model ID SHALL be left unchanged.

#### Scenario: The same model ID on another provider

- **WHEN** provider A declares a matching rule and the current model uses that ID under provider B
- **THEN** provider B's request is unchanged

#### Scenario: The payload names another model

- **WHEN** the request's `model` field is not the current model ID
- **THEN** the request is unchanged

### Requirement: Matching rules replace literal leading system prompt text

For each matching rule in declaration order, the extension SHALL replace every literal occurrence of `from` with `to` in the outgoing request's leading system prompt, leaving all other request fields and non-leading messages intact. A later rule SHALL observe the text produced by earlier rules. An empty `to` SHALL delete the matched text.

#### Scenario: Declaration order

- **WHEN** the first matching rule replaces `AA` with `BB` and the next replaces `BB` with `CC`
- **THEN** a leading system prompt containing `AA` becomes `CC`

#### Scenario: Later system or user messages are not rewritten

- **WHEN** `from` also appears in a user message or in a later `system`/`developer` message
- **THEN** those messages keep their original text

#### Scenario: An empty replacement deletes the text

- **WHEN** `to` is `""` and `from` occurs twice in the leading system prompt
- **THEN** both occurrences are removed and the request succeeds

### Requirement: Each supported API targets its leading system prompt

The extension SHALL locate the leading system prompt according to the model's API: `messages[0]` (`system` or `developer`, string or text-block array) for `openai-completions`, `input[0]` (`developer` or `system`, string) for `openai-responses`, top-level `system` (string or text-block array) for `anthropic-messages`, and `messages[0]` (`system`, string) for `ollama-chat`. Metadata on rewritten text blocks, such as `cache_control`, SHALL be preserved.

#### Scenario: OpenAI Completions with string content

- **WHEN** a matching model uses `openai-completions` and `messages[0]` has role `system` or `developer` with string `content`
- **THEN** only `messages[0].content` is rewritten, and later messages, `tools`, and other request fields stay unchanged

#### Scenario: OpenAI Completions with Anthropic cache-control content blocks

- **WHEN** a matching model uses `openai-completions` and `messages[0].content` is an array of text blocks carrying `cache_control`
- **THEN** each text block's `text` is rewritten and its `cache_control` property is preserved

#### Scenario: OpenAI Responses

- **WHEN** a matching model uses `openai-responses` and `input[0]` is a `developer` or `system` message with string `content`
- **THEN** only `input[0].content` is rewritten, and later `input` items, `tools`, and other request fields stay unchanged

#### Scenario: Anthropic Messages

- **WHEN** a matching model uses `anthropic-messages` and `system` is an array of text blocks (with or without `cache_control`)
- **THEN** each text block's `text` is rewritten while `cache_control`, `messages`, `tools`, and other request fields stay unchanged

#### Scenario: Ollama Chat

- **WHEN** a matching model uses `ollama-chat` and `messages[0]` is a `system` message with string `content`
- **THEN** only `messages[0].content` is rewritten, and later messages, `tools`, and other request fields stay unchanged

### Requirement: A missing phrase is not an error

When a matching rule's `from` text is not present in the leading system prompt, the extension SHALL skip that rule without raising, and later rules SHALL still run.

#### Scenario: The phrase is absent

- **WHEN** the leading system prompt does not contain `from`
- **THEN** the request is unchanged and no error is raised

#### Scenario: A later rule still applies

- **WHEN** the first matching rule's `from` is absent and a later matching rule's `from` is present
- **THEN** only the later replacement is applied

### Requirement: Unknown rule fields are ignored

A rule MAY contain fields other than `models`, `from`, and `to`. The extension SHALL ignore those fields and still apply `models`, `from`, and `to`.

#### Scenario: An extra field

- **WHEN** a rule includes a field other than `models`, `from`, and `to`
- **THEN** the rule still replaces `from` with `to`

### Requirement: Invalid replacement configuration fails loading

The extension SHALL reject a `promptReplacements` value that is not an array, a rule that is not an object, a `models` value that is missing or not a non-empty array of valid patterns, a `from` value that is not a non-empty string, and a `to` value that is not a string. The error SHALL name the provider and the field and SHALL NOT include the configured API key or token.

#### Scenario: An empty from

- **WHEN** a rule's `from` is `""`
- **THEN** loading fails with an error that names the provider and `from`

#### Scenario: The API key stays out of the error

- **WHEN** the provider entry has an `apiKey` (or `token`) and `promptReplacements` is invalid
- **THEN** the error does not contain that secret value

### Requirement: Absent or unexpected system prompt shapes are left unchanged

When a request has no leading system prompt in the shape expected for its API, the extension SHALL leave the request unchanged and SHALL NOT raise.

#### Scenario: First message is a user message

- **WHEN** an `openai-completions`, `openai-responses`, or `ollama-chat` request starts with a `user` message
- **THEN** the payload is unchanged

#### Scenario: Anthropic request without system field

- **WHEN** an `anthropic-messages` request omits `system`
- **THEN** the payload is unchanged

#### Scenario: Non-text block inside system array

- **WHEN** an `anthropic-messages` `system` array or `openai-completions` `messages[0].content` array contains a non-text block
- **THEN** the non-text block is preserved untouched and no error is raised
