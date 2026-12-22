---
"@indexyz/pi-idle-compression": minor
---

Set idleMinutes to "cache" to compact when the model's prompt cache expires. Contexts under 20,000 tokens are now skipped; set minContextTokens to 0 to compact them as before.
