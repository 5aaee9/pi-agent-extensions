---
"@indexyz/pi-autocompact": patch
---

Skip boundary and idle-input compaction when the session shuts down, restarts, or stops being idle while loading settings, guard concurrent idle-input events against re-entrant compaction, and avoid leaving a stale status indicator or notification after shutdown.
