---
"@indexyz/pi-provider-sub2api": patch
---

Improve runtime performance across streaming compaction, request hooks, model caching, and footer rendering by streaming SSE compaction responses without full-body buffering, precompiling prompt-replacement patterns, eliminating redundant per-turn cloning and deep-equality work, and removing unused billing/quota parsing overhead.
