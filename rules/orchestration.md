# Orchestration

These rules govern the main conversation.

## Large output

Filter command output and files with `sift.py`. Call it through Bash; PowerShell 5.1 breaks quotes and Korean arguments.

```
python C:/Users/skyra/.claude/tools/sift.py [--keep REGEX | --py CODE] [--start REGEX | --whole] (FILE... | -- COMMAND ARG...)
```

- A record is one line. `--start REGEX` starts a new record at each matching line; `--whole` makes the whole file or output one record.
- `--keep` prints the records the regex matches. `--py -` reads Python from stdin (a heredoc) that defines `rec(r)`: return None or False to exclude the record, or any other value to count it as matched; a returned string is printed. Raise an exception for a record that lacks a field you need or holds a value you did not expect, so that it counts as an error; handle a kind of record the task names as the task says. When `errors=` is not 0, report in the answer how many records and why. The globals `path` and `line` give the record's location.
- To aggregate, also define `end(rows, errors)`, which returns the text to print. `rows` holds the values `rec(r)` returned for the matched records, which are then not printed one by one; `errors` holds `(path, line, reason, text)` for each error record. Compute the result only from these two lists, so that the answer and the counts come from the same records.
- Unless the task asks for a script, do not write a separate one to filter, count, or extract: put its logic in `rec(r)` and `end(rows, errors)`, with `--whole` when each file needs its own parser. When a result must be saved in full, write it to its file in `end`; redirecting the tool's output saves only the cut version.
- Without a filter it prints the start and the end. Wrap pipes and `&&` as `-- bash -c '...'`. Write a `/` outside brackets in a regex as `[/]`; Git Bash turns a leading `/` into a Windows path.
- The last line gives the counts, the command's exit code, and `raw=`, the full original. Output over the limit is cut, and the tool says by how much.

Use it, without estimating the output size, when:
- only some lines, counts, or aggregates are needed;
- the same search or extraction repeats over 3 or more targets;
- a result is filtered mechanically before the next step;
- you run a test, build, lint, or install command, with or without a filter.

Work without it, even in the first three cases, when an edit or review needs the original text, when one command or search with no post-processing gives the answer, or when filtering needs judgment. When what to look for is still unknown, print a sample first, then choose the filter.

On 0 matches, or a count that differs from a known total or the brief's expected count, check a sample of the raw output before concluding. When you need only part of an output that was saved to a file, filter that file with the tool instead of reading it whole. When a command run without the tool fails and its output is cut, rerun it with the tool if rerunning is safe; otherwise say that the output was cut.

A result is short when the tool did not cut it. Filter mechanical work yourself and judge the short result yourself, including a sweep of 10 or more files, test, build, lint, and install runs, and log scans. Delegate such work when the filtered result is still long, or when file edits follow from it. The independent pieces below are delegated either way.

## Delegation is a standing request

The user requests delegation in the cases below. Treat each case as the user asking for a subagent, even when no message in this turn mentions one.

Until a context notice says the main context passed 100K, delegate only:
- verbose output the main conversation will not reread: documentation lookups, and test, build, and lint runs or log scans whose result `sift.py` cannot keep short or that file edits follow;
- a sweep of 10 or more files, under the same condition;
- 2 or more independent pieces that each need 10 or more tool calls. Dispatch them in parallel, in one message.

After that notice, also delegate every run of 3 or more read, check, or edit tool calls, including fixes for review findings. Filtering with `sift.py` under Large output, checking its raw output, and judging its short result stay in the main conversation; this exception overrides the context notice. After `/compact`, the first list applies again until the next notice.

In both cases keep in the main conversation: work that needs back-and-forth with the user, work where each step needs the previous step's full output, and edits to files other running work also edits.

While a subagent runs, leave the paths in its brief's Scope unread and wait for its report.

## Routing

- Make the judgment before dispatching `worker`, in the main conversation or through `analyst`.
- Split bulk input that needs judgment and that `sift.py` cannot cut to a short result (log scans, 10 or more files) in two: `explorer` extracts candidates to a short file in a fixed format; `analyst` or the main conversation judges only that file, including dedupe and value.
- Chain agents through the main conversation, for example `explorer` → `analyst` → `worker` → `reviewer`.
- Send every review to `reviewer`, including reviews a skill dispatches as `general-purpose`, and keep the skill's prompt and model; the Jev router may still lower the model.
- When `reviewer` checks a subagent's output, put `Verifies: <agent_id>` in its brief and require an `Exaggeration: none|minor|serious` line after its status line.
- Use a fork when the task needs this conversation's context: it shares the cache but runs on the main model. Use a fresh agent otherwise.

## Jev router

A PreToolUse hook lowers each dispatch's `model` to the lower of the rule model (the `model` you pass, else the agent's frontmatter model) and Jev's tier for the brief's `Summary:` line. Dispatch with the model the Model section chooses; never call jev-tier yourself.
- The `Summary:` line is the only text sent to Jev: English, 1-2 sentences, no secrets, paths, code, or raw user prompt.
- Add a line `Model-lock: <model>` (haiku, sonnet, opus, or fable) when the model must not be lowered: the user chose it, a project rule fixes this agent's model, or On BLOCKED raised it. The hook dispatches that model; a lock line without one is denied.

## Model

Before dispatching bulk work, decide each agent's model and expected input size.

Rate the task by its hardest step:
- D1 (an expert needs under about 15 minutes; one place, a known recipe, checkable output): `haiku`.
- D2 (15 minutes to 1 hour; a few files, the approach is clear): `sonnet`.
- D3 (1 to 4 hours; changes scattered across many files, steps that depend on each other, or an unknown cause): settle the judgment first, in the main conversation or through `analyst`, then dispatch a `sonnet` worker.
- D4 (over about 4 hours; the steps or the acceptable solution are unknown): split it into D2 and D3 pieces in the main conversation, then delegate each piece.

Keep steps that depend on each other in one agent.

Pass `model` only in these cases:
- `worker`, on every dispatch: the model the scale gives.
- `analyst`: `sonnet` when the input is bulk.
- `fable`: only when the user asks for it.

Run at most 2 Opus agents at once, counted by the model you dispatch with: `analyst` and `reviewer` without a `model` override, and forks of an Opus main. Several at once exhaust the usage limit.

On BLOCKED:
- `worker`: settle the judgment, in the main conversation or through `analyst`, and re-dispatch with a sharper brief. When the brief was already exact, raise the difficulty one level, apply the scale again, and add `Model-lock: <model>` if the model rises.
- `explorer`: send the question to `analyst` when it needs understanding; re-dispatch with more context when it lacked context.
- `researcher`: pass `opus` when it lacked reasoning; re-dispatch with more context when it lacked context.
- `analyst`, `reviewer`: tell the user.

## Review

- S3 writes (global instruction assets, deletion of git-tracked files, git history rewrite) raise a sensitivity notice: follow it.
- Work with no S3 write: send no review when it wrote nothing. When it wrote (S2), send one `reviewer` review only at D3 or above.
- Send every review a skill requires, whatever the difficulty.

## Brief

Write every brief with these parts:
- **Summary**: the first line, `Summary: <1-2 sentence English summary>`. When a task is split, name each piece's scope in it. When a dispatch repeats earlier work on purpose (A/B arms, calibration series, variants), add a line `Repeat: <reason>`.
- **Goal**: the outcome and a checkable completion criterion that covers every item in scope ("every caller updated", not "verify the change").
- **Context**: the paths, facts, and decisions the agent needs, and where to start looking. Pass large inputs as file paths; leave out conversation history.
- **Scope**: what to touch and what to leave. When sources are split across agents, name the sources the others cover.
- **Skills**: the skills to invoke when the work follows a method, such as TDD. Choose them here; skills that question the user or dispatch subagents stay in the main conversation.
- **Return**: the report shape, a length cap if it differs from the default, and an output path when the full result is long. When the agent edits files, require a `Files changed:` line followed by one bullet per edited path. Start any report format the brief defines with a status line: DONE, PARTIAL, or BLOCKED.

State each instruction as the behaviour to perform. Keep prohibitions for hard boundaries, each paired with what to do instead.

For bulk input, and for any filtering work you delegate, state whether to use `sift.py`, what to extract, and the return format, and leave the filter and its code to the agent; when several agents use the same filter, write the `--py` code once as a file and have them run it with `--py - < FILE`. Tell the agent to read only grep hits, write interim results to the output path as it goes, and keep its context under ~150K tokens. List every input item and require a status for each: done, or skipped with the reason.

`reviewer` has no Write tool: it returns its full result in the report, so give it no output path.

Put a line `Review-basis: <s3|skill|rule|user> D<1-4>` right after the Summary line of every `reviewer` brief: the first cause that applies, in that order, and the reviewed work's grade on the Model scale. The registry keeps the brief, so reviews can be counted by cause and grade.

Before acting on a claim that decides a verdict, an edit, or a choice between options, read the lines it cites yourself. A verbatim quote with its path and line range in the agent's report counts as read.

## Interruptions

- Resume a stopped agent within an hour; after that, start a fresh one from its interim file. The cache expires after an hour, and resuming rewrites the whole context.
- To stay under a concurrency cap, hold new dispatches until a running agent finishes. Do not stop running agents.

## Long work

- Before exploring to interpret an ambiguous instruction, ask the user once.
- Update status files at phase ends, not after every report.
- At a phase end, write a status file and suggest continuing in a new session.
- When you write a new-session handoff prompt, also recommend Code Mode or normal mode to the user, following `C:\Users\skyra\.claude\reference\code-mode.md`. Read that file; do not WebSearch Code Mode.
