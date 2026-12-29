---
"@indexyz/dsh-prompt-suggestions": patch
---

Keep an in-flight suggestion alive while another open page watches the session even if its query is still in transit or sleeping between retries, cancel or skip generation once the last watcher leaves, and prevent a delayed Down Arrow request from an earlier turn from parking on or cancelling the next turn's generation.
