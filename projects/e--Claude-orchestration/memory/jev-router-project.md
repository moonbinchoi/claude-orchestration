---
name: jev-router-project
description: "Jev model router for orchestration: live hooks, where the records live, non-obvious facts"
metadata:
  node_type: memory
  type: project
  originSessionId: 90b13c1f-288a-416d-aa29-484471434ed4
  modified: 2026-11-10T06:31:57.423Z
---

Live hooks, all entered through `jev/agent-hooks.mjs`: router `router-guard.mjs` on PreToolUse as min(rule model, Jev tier), and main never calls jev-tier; main-session pick `main-pick.mjs` on the first prompt only; `stale-resume.mjs` on UserPromptSubmit; the registry (dispatch, link and stop events), which `hooks/sensitivity-notice.mjs` reads. The router request is form A13: summary plus agent type, never the agent description (that form failed the replay). main-pick sends `{summary}` and opens each instruction with its `ROLE` text (form M3).

Records (design, decisions, history): `E:\Claude\orchestration\docs\research\global-orchestration\scratch\jev-router-design.md` and `jev-router-status.md`; shadow review `E:\Claude\orchestration\docs\research\global-orchestration\shadow-review-2026-10-22\`; research synthesis `E:\Claude\orchestration\docs\research\global-orchestration\jev-research-2026-10-22\00-synthesis.md`; re-measure decisions `E:/Claude/orchestration/docs/design/2026-11-07-jev-shadow-remeasure/decision.md` and `status.md` there; harness audit of 2026-12-22 (why there is no effort question in the router, no duplicate guard and no retry guard) `E:/Claude/orchestration/docs/design/2026-12-22-harness-feature-audit/audit.md`; replay on the 5.6 models (why the router wording, the attributes and stepping up only from haiku were rejected, and why main-pick uses form M3) `E:/Claude/orchestration/docs/design/2026-12-24-jev-router-mainpick-refresh/status.md`. Key is user env var `TYPESAFE_API_KEY`; `node jev-tier.mjs doctor` checks it and warns when `jev-latest` moves.

**Why:** quality-first model routing at near-zero cost.

Non-obvious facts:
- PreToolUse `updatedInput` can rewrite Agent `model` and `effort` (CLI 2.1.302, foreground).
- Subagents report via a `SubagentHandback` tool call (VS Code extension and CLI). In VS Code, SubagentStop `last_assistant_message` is then empty; read the handback from `agent_transcript_path`. The hook often runs before the handback line is on disk (131 of 166 stops on 2.1.312+), so it re-reads up to 1.5 s and logs `waited_ms`; check that field next time. `api-request-blob` lines replay old turns, so only `assistant` lines count as a handback. On the CLI the hook read the status without waiting (4 of 4 stops on 2.1.357).
- VS Code dispatches run in the background, so a PostToolUse(Agent) notice does not fire at the dispatch there.
- analyst, explorer and researcher have `omitClaudeMd: true`: only the brief reaches them, never CLAUDE.md or `rules/*.md`.
- Nested `claude -p` inherits CLAUDE_CODE_ENTRYPOINT; `CLAUDE_CODE_SESSION_ATTENDED=0` marks it. The Bash sandbox blocks brace-and-quote heredocs.
- Jev cannot tell a lie from a true claim by text; sentence-only stop detection fails even with Jev (translated check: 5 of 6 blocks false).
- User decisions can be missing from design records; when the user says something was decided, check the records against transcripts.

**How to apply:** the user decides on Jev changes from logged records and prefers that over new paired experiments; do not re-propose what the audit removed without new evidence. Put report-format fixes in `rules/orchestration.md`, not `agents/*.md` (user principle: an agent definition holds only content about that agent). TypeSafe retention is "as long as necessary" (no fixed period; the user accepted it for doctor and synthetic/English summaries only). The English-only guard (>5% non-ASCII) is user-decided; the user rejected a zero-tolerance variant. Related: [[global-orchestration-design]], [[jev-usage-reference]].
