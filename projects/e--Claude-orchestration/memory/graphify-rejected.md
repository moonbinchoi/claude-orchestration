---
name: graphify-rejected
description: graphify (code graph CLI) adoption rejected 2026-12-03; do not re-propose without new evidence; evidence folder location
metadata:
  node_type: memory
  type: project
  originSessionId: 1577edab-0403-4ed7-9a18-a406c0fbf24e
  modified: 2026-12-03T06:13:09.009Z
---

The user rejected adding graphify (PyPI `graphifyy`) to the global harness on 2026-12-03 and stopped the design.

**Why:** real explorer-session A/B showed no token gain even at 20+ grep candidate files (+1.7%, within rep noise); every independent agent-session report found more tokens; documents (md, PDF) enter the graph only through LLM extraction, and `update` never refreshes them.

**How to apply:** do not propose graphify or a similar code-graph routing rule unless the user brings new evidence (e.g. a measured gain on a 1,000+ file repo). Evidence: E:\Claude\orchestration\docs\design\2026-12-03-graphify-harness\ (intent.md rejected, evidence/) and ..\2026-12-03-graphify-eval\.
