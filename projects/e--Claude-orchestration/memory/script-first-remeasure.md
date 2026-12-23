---
name: script-first-remeasure
description: Remeasure large tool output on or after 2027-01-22; a new session in E:\Claude\orchestration offers it first, unasked
metadata:
  type: project
---

`sift.py`, `bashOutputMaxChars` and the Large output rule went live on 2026-12-23. The remeasurement is due 2027-01-22. In any new session opened in `E:\Claude\orchestration` on or after that date, offer the remeasurement first, without being asked.

**Why:** The user wants to know whether large results still enter the main context by the three paths the setting does not cover (Code Mode `Poll` results, re-reads of saved command output, failed commands), and to decide about a hook only with that evidence.

**How to apply:**
1. Run `python E:/Claude/orchestration/docs/design/2026-12-22-script-first-output/scripts/measure.py C:/Users/skyra/.claude/projects`. The last four lines give the share per path and `sum %`. Before the change the sum was 16.90 (`runs/measure-before-g6.txt` in the same folder).
2. `sum %` 15 or more: show the share of each path, propose a hook review only for the paths that have results over 10,000 characters, and wait for the user's decision. Below 15: report the result and propose nothing.
3. Say in the report that sessions started before 2026-12-23 and continued after it can be mixed in.
4. When the result is reported (below 15) or the user has decided (15 or more), delete this file and its line in `MEMORY.md`.

Design folder: see [[harness-design-docs-location]].
