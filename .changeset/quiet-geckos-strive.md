---
"@indexyz/pi-provider-sub2api": minor
---

Add `native_compaction` to provider entries in `sub2api.json`. Set it to `false` to have Pi write its own text summaries for `/compact`, threshold compaction, and overflow recovery while chat requests keep the Codex transport. Sessions that already hold a native checkpoint and `/openai-compress` still compact natively.
