# Claude Code "Code Mode" (reference)

Source: official docs https://code.claude.com/docs/en/code-mode. Re-check the docs only if the Claude Code version is newer than v2.1.329; the feature is experimental and "may change or be removed in any release".

## What it is
- Opt-in, off by default. Claude writes JavaScript that makes several tool calls in one step; Claude Code runs it in the session. Without it, tools (Bash, Read, Edit, ...) are called one at a time.
- Model-facing tools: `REPL` (runs the script; persistent JS context, tools are bare globals such as `$`, `edit`, `file`, MCP tools via `tools.*`) and `Poll` (collects script results/events). Taken from the tool descriptions in this user's Code Mode sessions; the official docs name only `REPL` explicitly and Poll comes from a third-party analysis.
- Docs say it fits: one change repeated across many files; a search whose results need filtering before reading; several independent commands run at once.
- Token-savings claims ("37% fewer tokens") are disputed; one test showed system-tool tokens 24.6k -> 11.1k. Do not quote a percentage as fact.

## Enable / disable
- Env var `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`, set in the shell before launching `claude` or under `"env"` in `~/.claude/settings.json`. Ignored in project settings files. First launch asks for confirmation; the session then shows `Code Mode (experimental) is on`.
- Off: remove the variable or set `0` (a `0` anywhere keeps it off). Admins can block it with `"CLAUDE_CODE_EXPERIMENTAL_CODE_MODE": "0"` in managed settings; managed settings cannot force it on.
- Mode is fixed per session at launch. Switching needs a new session.
- On this machine: `~/.claude/settings.json` env has no Code Mode entry, yet sessions run in Code Mode, so it is enabled from the shell environment.

## Requirements
- Claude Code >= v2.1.323 (agent teams >= v2.1.326; feature-flag fetch off or OpenTelemetry on >= v2.1.329).
- Models: Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2.
- Claude subscription or Console account. Not via gateway, Bedrock, AWS, Google Cloud, Foundry; not for HIPAA or zero-data-retention orgs.
- Interactive terminal `claude` only (not VS Code panel, Desktop app, cloud sessions). Native build; Windows needs Git for Windows. Not with an API key helper set.

## Behavior and limits
- Permissions: each inner tool call still goes through deny/ask rules and PreToolUse hooks under its normal tool name. In auto and bypassPermissions modes code runs without a prompt (except calls no mode auto-approves). In auto mode the classifier reviews the code, not each call, and cannot see run-time values. Other modes prompt per call. `"ask": ["REPL"]` gates the code itself.
- Sandbox covers shell commands from the code; the JS and its file/web/MCP calls run outside it.
- PostToolUse hook matching `REPL` can inspect/redact output (`tool_response`, `updatedToolOutput`).
- Foreground code stops after 10 min; background code up to 2 h (start in auto or bypassPermissions). A timed-out PreToolUse hook refuses the call. Esc stops the code; `/tasks` lists leftover background work.
- Unavailable: Remote Control, Claude in Chrome, computer use. The session cannot move to Desktop or become a background session; `/fork` cannot start a background copy.
- Resume: a Code Mode session resumes only when launched with the env var on; a non-Code-Mode session resumes without it.
- A bare `Code Mode (experimental) isn't available` line names the reason; the docs table maps reasons to fixes.

## Handoff recommendation guide
Use when writing a new-session handoff prompt. Judge from the next session's planned work and the user's environment; the user launches the session and chooses the mode.
- Do not weigh the current session's surface (VS Code extension/GUI or CLI). The user switches between GUI and CLI as needed, so a GUI session is no reason to lean toward normal; judge only from the next work. If Code Mode is recommended, the user launches that session in the CLI.
- Recommend Code Mode when the next work is mostly repeated edits over many files, filter-heavy searches/log scans, or many independent commands, and none of the "normal" conditions apply.
- Recommend normal when any of: the next work itself needs Remote Control, Chrome, computer use, Desktop/VS Code, or a background session; mostly short steps or heavy back-and-forth with the user; relies on auto-mode classifier reviewing each call; must run unattended with strict per-call prompts; unsure whether the launch environment meets the requirements.
- State the recommendation with a one-line reason, and say which mode the current session is in (REPL tool present = Code Mode). If Code Mode is recommended and the user's launch is not already Code Mode, say it needs `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` at launch.
