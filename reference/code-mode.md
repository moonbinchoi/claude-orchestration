# Claude Code "Code Mode" (reference)

Sources: official docs https://code.claude.com/docs/en/code-mode and the Claude Code changelog, checked at v2.1.357. Re-check them only if the installed version is newer; the feature is experimental and "may change or be removed in any release". Where the two conflict, this file follows the changelog and says so.

## What it is
- Opt-in, off by default. Claude writes JavaScript that makes several tool calls in one step; Claude Code runs it in the session. Without it, tools (Bash, Read, Edit, ...) are called one at a time.
- Model-facing tools: `REPL` (runs the script; persistent JS context, tools are bare globals such as `$`, `edit`, `file`, MCP tools via `tools.*`) and `Poll` (collects script results/events). The official docs name only `REPL`; `Poll` and the globals come from the tool descriptions in this user's Code Mode sessions.
- Only what the code returns or prints reaches the context, so a script that returns raw output saves nothing: filter inside the code. Output too long to show is cut in the middle, with a path to the uncut text.
- Docs say it fits: one change repeated across many files; a search whose results need filtering before reading; several independent commands run at once.
- Token-savings claims ("37% fewer tokens") are disputed; one test showed system-tool tokens 24.6k -> 11.1k. Do not quote a percentage as fact.

## Enable / disable
- Env var `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`, set in the shell before launching `claude` or under `"env"` in `~/.claude/settings.json`. Ignored in project settings files. First launch asks for confirmation; the session then shows `Code Mode (experimental) is on`.
- Off: remove the variable or set `0` (a `0` anywhere keeps it off). Admins can block it with `"CLAUDE_CODE_EXPERIMENTAL_CODE_MODE": "0"` in managed settings; managed settings cannot force it on.
- Mode is chosen at launch. Turning it on needs a new session.
- On this machine: the VS Code command `Claude Code: Open in CLI Code Mode` (local extension claude-launchpad) opens a terminal session with the variable set. It is set nowhere permanent, so every other launch runs in normal mode.
- Subagents: one with a `tools` list uses Code Mode only if the list includes `REPL`. No agent in `~/.claude/agents` lists it.

## Requirements
- Claude Code >= v2.1.323 (agent teams >= v2.1.326; mods that hook tool calls >= v2.1.327; feature-flag fetch off or OpenTelemetry events/metrics on >= v2.1.329; cloud providers >= v2.1.331; OpenTelemetry tracing >= v2.1.333).
- Models: Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2, or later.
- Claude subscription, Console account, or a cloud provider (Bedrock, Google Cloud, Foundry, Claude Platform on AWS). Not through a gateway, with Claude for Government, or for orgs on the HIPAA configuration.
- Interactive terminal `claude` only (not VS Code panel, Desktop app, cloud sessions). Native build; Windows needs Git for Windows. Not with an API key helper set on a direct connection to Anthropic. Agent-team teammates in split panes start without it.

## Behavior and limits
- Permissions: each inner tool call still goes through deny/ask rules and PreToolUse hooks under its normal tool name. In auto and bypassPermissions modes code runs without a prompt (except calls no mode auto-approves). In auto mode the classifier reviews the code, not each call, and cannot see run-time values. Other modes prompt per call. `"ask": ["REPL"]` gates the code itself; the prompt does not show the code, and approving it in auto mode starts the code even when the classifier would have blocked it.
- Code can search with `Grep` and `Glob` without a Bash command, so a Bash-only rule or hook misses those searches. A command can reach a Bash hook as `cd 'app' && git push`: check each part.
- PreToolUse hook failure: a timeout refuses the call; any other failure lets it go on to permission checks. `"onFailure": "block"` refuses in both cases, `"continue"` lets both go on.
- Sandbox covers shell commands from the code; the JS and its file/web/MCP calls run outside it.
- PostToolUse hook matching `REPL` can inspect/redact output (`tool_response`, `updatedToolOutput`); if that hook crashes, times out or prints invalid JSON, Claude gets the original output. UserPromptSubmit hooks do not receive code output.
- Foreground code stops after 10 min; background code runs up to 2 h (start the session in auto or bypassPermissions). Esc stops the code; `/tasks` lists leftover background work.
- Unavailable: Claude in Chrome, computer use, MCP events, connector file transfers, moving the session to the Desktop app.
- Remote Control, `/background` and `/fork` work since v2.1.339 (changelog). The docs page still lists them as unavailable.
- Resume: with Code Mode on, a Code Mode session resumes in Code Mode, without its earlier script variables. With it off, the session usually moves to the ordinary tools for good (changelog v2.1.339; the docs page still says it is refused). A session started without Code Mode always resumes without it.
- A bare `Code Mode (experimental) isn't available` line names the reason; the docs table maps reasons to fixes.

## Handoff recommendation guide
Use when writing a new-session handoff prompt. Judge from the next session's planned work and the user's environment; the user launches the session and chooses the mode.
- Do not weigh the current session's surface (VS Code extension/GUI or CLI). The user switches between GUI and CLI as needed, so a GUI session is no reason to lean toward normal; judge only from the next work. If Code Mode is recommended, the user launches that session in the CLI.
- Recommend Code Mode when the next work is mostly repeated edits over many files, filter-heavy searches/log scans, or many independent commands, and none of the "normal" conditions apply.
- Recommend normal when any of: the next work itself needs Chrome, computer use, MCP events, connector file transfers, or Desktop/VS Code; most tool calls will run in subagents, which do not use Code Mode here; mostly short steps or heavy back-and-forth with the user; relies on auto-mode classifier reviewing each call; must run unattended with strict per-call prompts; unsure whether the launch environment meets the requirements.
- State the recommendation with a one-line reason, and say which mode the current session is in (REPL tool present = Code Mode). If Code Mode is recommended and the user's launch is not already Code Mode, say it needs `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` at launch.
