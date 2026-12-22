---
name: review-rule-recheck-2026-11-22
description: "On or after 2026-11-22 (end of the Jev shadow period), raise the review-rule decision again with the user without being asked"
metadata:
  node_type: memory
  type: project
  originSessionId: 9605e952-b58d-4747-849b-63f5c3a9f5bf
  modified: 2026-11-17T07:29:38.051Z
---

On 2026-11-17 the user decided that `~/.claude/rules/orchestration.md` section "Review" sends every review a skill requires, whatever the difficulty, while other S2 work is reviewed only at D3 or above.

The user asked to be reminded when the shadow period ends (2026-11-22). If the effect is good, the plan is to remove the skill exception and apply one review rule to all work (user confirmed this reading on 2026-11-17).

**Why:** the user wants to judge the review rule on measured effect before widening it.

**How to apply:** in the first session on or after 2026-11-22 that touches the harness, the Jev router, or [[jev-router-project]], bring this up first. Evidence to show: reviewer dispatches per session from `~/.claude/jev/registry.jsonl` (`subagent_type: reviewer`), split by whether a skill required them and by D grade, with how many found Critical or Important issues. Reviewer briefs dispatched after 2026-11-17 carry `Review-basis: <s3|skill|rule|user> D<1-4>` right after the Summary line; the registry stores the brief lowercased with whitespace collapsed, so count only the first match of `review-basis: (s3|skill|rule|user) d[1-4]` per `dispatch` event (a brief can quote an example value later in its text); and the re-measurement in `E:\Claude\orchestration\docs\design\2026-11-11-harness-orchestration-improvement\result.md` (Task 12). Two wording gaps to settle at the same time are in that folder's `sdd/progress.md` (last "Minor (deferred)" line). Delete this memory once the user has decided.
