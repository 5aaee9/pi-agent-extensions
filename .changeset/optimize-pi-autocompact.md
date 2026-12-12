---
"@indexyz/pi-autocompact": patch
---

Reduce hot-path overhead on turn boundaries and idle input by skipping context-usage scans when no threshold applies, reading user and project settings concurrently, and avoiding unnecessary allocations during compaction planning and limit resolution.
