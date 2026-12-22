---
"@indexyz/pi-ask": minor
---

Skip a single question with `s`, and cancel a form with a reason for the agent with `c`. Questions now also open in editors and other RPC clients, as Pi dialogs. An optional timeout lets the agent continue when nobody touches the form; it is off by default. RPC clients that never answer dialogs should set it, because the tool no longer returns at once there.
