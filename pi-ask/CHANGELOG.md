# Changelog

## 0.5.1

### Patch Changes

- Prevent auto-submit from leaving the TUI form in a completed zombie state on non-finishing navigation, complete RPC remote flows synchronously on settlement so concurrent or post-timeout submits cannot be acknowledged and dropped, remove the duplicate RPC dialog timeout that could swallow `timedOut: true`, and honor the tool's `AbortSignal` in TUI mode.

## 0.5.0

### Minor Changes

- Skip a single question with `s`, and cancel a form with a reason for the agent with `c`. Questions now also open in editors and other RPC clients, as Pi dialogs. An optional timeout lets the agent continue when nobody touches the form; it is off by default. RPC clients that never answer dialogs should set it, because the tool no longer returns at once there.

### Patch Changes

- Save `pi-ask.json` in one step, so another Pi process never reads a half-written file.

## 0.4.0

### Minor Changes

- Press Ctrl+] to collapse an open question to one line and read the conversation behind it. Change or turn off the key with keymaps.global.collapse.

## 0.3.2

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.3.1

### Patch Changes

- Optimize keymap matching, terminal rendering, text wrapping, schema validation, and session branch scanning in the ask UI and commands.

## 0.3.0

### Minor Changes

- Use Pi’s native blocked status for questions. Pi 1.5.0 or newer is needed for status reporting; older hosts no longer receive a fallback OSC 7501 record.

## 0.2.5

### Patch Changes

- Keep the system prompt's model name up to date when you switch models while a tool is running.

## 0.2.4

### Patch Changes

- Update for Pi 1.9.0: mark `ask_user_question` with `exposure: "model-only"` so it stays excluded from codemode sandboxes, and handle `session_compact_failed` in the legacy OSC 7501 resting status fallback.

## 0.2.3

### Patch Changes

- Recognize question-mark, digit, and other single-key form shortcuts in terminals using Kitty CSI-u or xterm modifyOtherKeys.

## 0.2.2

### Patch Changes

- `/answer` now falls back to the chat model when the configured extraction models have no credentials, where it previously failed with `Provider is not configured`. The settings overlay and configuration docs name `@indexyz/pi-ask`.
- With auto-submit on, answering with a number key now submits the form, as confirming with Enter already did.

## 0.2.1

### Patch Changes

- Detect native blocked-question status from the active Pi dialog and retain OSC fallback when unavailable. Verify tool calls and terminal dialogs through real hosts, and correct the configuration package identity.

## 0.2.0

### Minor Changes

- Report an open ask form as blocked in the OSC 7501 program status (built in on Pi 1.5.0+, with a fallback on older Pi) and retire the osc7501 notification channel

## 0.1.0

### Minor Changes

- Add structured ask_user_question flows with OSC 7501 status notifications.
