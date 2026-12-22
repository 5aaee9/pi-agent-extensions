## Decisions

- **Count sent prompts, not picks from the list.** `@zigai/pi-mention-skill` counts only completions, so a skill typed in full never rises. Sending is what shows that a skill was used.
- **One decaying number per skill.** A score halves every two weeks and each use adds one. This covers both "often" and "lately" without a log of uses, and an unused skill drops out of the file after about three months.
- **A better match still wins.** While a name is being typed, use decides only between equally good matches, so typing a full name always offers that skill first.
- **One file for all projects.** Skills are mostly global. Counting per project would start every new project with no history.
- **A failed save never blocks a prompt.** The user is told once per session. A damaged file counts as no history and is replaced on the next use.

## Risks

Two Pi processes that save in the same few milliseconds can lose one count. The file itself stays whole because it is replaced by rename.
