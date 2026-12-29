# Changelog

## 0.4.0

### Minor Changes

- Support DeepSeek Harness 0.4.x (`>=0.4.0-rc.1 <0.5.0-0`), migrate client remote service keys to Cordis 4.3 `:` syntax (`remote:settings`, `remote:models`), and declare `MessageSourceMap` on `@deepseek-ai/dsh-llm/types`. For dsh 0.3.x, keep version 0.3.1.

## 0.3.1

### Patch Changes

- Show suggestions that sometimes went missing: after a reply that ended almost at once, on a slow or busy page, and when the same session was also open in a page you left.

## 0.3.0

### Minor Changes

- Choose a separate, cheaper model for suggestions in Settings, and press Down Arrow for a different suggestion.

## 0.2.1

### Patch Changes

- Verify compatibility with DeepSeek Harness 0.3.0-rc.4.

## 0.2.0

### Minor Changes

- Enable next-message suggestions on dsh 0.3.x, starting with 0.3.0-rc.2. For dsh 0.2.x, keep version 0.1.1.

## 0.1.1

### Patch Changes

- Rebuilt and retested against the dsh 0.2.2-alpha.2 host line, including its cordis 4.0.6-alpha.1 and schemastery 3.18.6-alpha.1 releases.

## 0.1.0

### Minor Changes

- First release: show a dim next-message suggestion in the empty dsh composer after a successful live reply, accept it with Tab or Right Arrow without auto-submitting, dismiss it with Escape, and persist a General settings switch. Generation uses the conversation's current model with low reasoning, at most eight recent visible exchanges, a 30-second deadline, no tools, no session writes, and no goal inheritance.
