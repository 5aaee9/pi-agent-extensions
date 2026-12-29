---
"@indexyz/pi-continue": patch
---

Prevent rapid or concurrent `/continue`, `F5`, and `Alt+R` triggers from retrying the same interrupted turn more than once or injecting duplicate empty retry messages, and cancel pending retry waits on session shutdown or tree navigation.
