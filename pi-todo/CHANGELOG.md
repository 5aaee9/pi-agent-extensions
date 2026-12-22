# Changelog

## 0.2.0

### Minor Changes

- Click the panel's heading in fullscreen mode to collapse or expand it, and set maxWidgetLines to 0 to turn the panel off. A child session's run no longer hides completed tasks from the main session's panel.

## 0.1.3

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.1.2

### Patch Changes

- Speed up session branch replay with compiled schema validation and clear-point skipping, replace repeated task scans with single-pass overlay and `/todos` formatting, use O(V+E) dependency cycle checks, and remove the startup pre-warm timer.

## 0.1.1

### Patch Changes

- Keep completed tasks hidden by the row limit available when you expand the todo panel on the next turn.

## 0.1.0

### Minor Changes

- Add a repository-owned todo extension with compact backward-compatible session persistence.
- Fix the package file manifest for the first release.
