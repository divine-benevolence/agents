[← Back to Table of Contents](./README.md)

# Chapter 14 — Build Your First Agent

You have seen the loop, the tools, the context window and the ways agents fail. Now you will build one from scratch: about 180 lines of Python on the raw Messages API, with no framework. Once you have written every moving part yourself, every framework in [Chapter 13](./13_agentic_frameworks.md) becomes easier to read, because they all wrap this same loop.

The complete program is in [`examples/first_agent/`](https://github.com/divine-benevolence/agents/tree/main/examples/first_agent), together with an eval and an offline test that needs no API key. At the end of the chapter you will rebuild the agent on the Claude Agent SDK and compare what you gain with what you give up.

## What we're building

A **research assistant for a folder of markdown files**. Point it at this guide and ask "What's the difference between a workflow and an agent?" It searches, reads the passages it needs and answers with every claim cited as `[file:line]`. Then the program checks each citation against the real file.

Why this project? It is **useful**: point it at your team's docs or your own notes. It is **safe**: it can only read markdown files in one folder, and its one write asks you first. And it is **checkable**: a citation either points at a real line or it doesn't. That last property matters most. If you can verify an agent's output, you can evaluate the agent and improve it.

<div class="diagram">
<div class="diagram-title">One question, answered</div>
<div class="flow">
  <div class="flow-node accent wide">❓ Question <small>"What's the difference between a workflow and an agent?"</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node blue wide">🔍 search_docs <small>find candidate lines across every file</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node blue wide">📖 read_doc <small>read around the best hits; repeat until there's enough</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node purple wide">📝 Answer <small>a direct answer, every claim cited as [file:line]</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node green wide">✅ Citation check <small>code confirms each cited file and line exists</small></div>
</div>
</div>

| Concept | Where it shows up |
|---|---|
| The agent loop and stop reasons | `run_turn()` ([Chapter 4](./04_the_agent_loop.md)) |
| Tools designed for a model | Bounded outputs, line numbers and errors that say what to do next ([Chapter 6](./06_tools_mcp_and_skills.md)) |
| Strict tool schemas | `schema()` builds schemas the API enforces |
| Context engineering | Search before reading, 300-line pages, a frozen system prompt, prompt caching ([Chapter 5](./05_context_engineering.md)) |
| Human in the loop | `save_note` runs only after you approve it |
| Verification at the boundary | `check_citations()` ([Chapter 8](./08_planning_and_reasoning.md)) |
| Evaluation | Five cases, three trials each, reported as pass^3 ([Chapter 18](./18_evaluation.md)) |
| Least privilege | Read-only tools fenced into one folder, and no network ([Chapter 19](./19_safety_and_security.md)) |

## Prerequisites

```bash
pip install anthropic             # Python 3.10+
ant auth login                    # Anthropic's CLI sign-in; or: export ANTHROPIC_API_KEY=...
export AGENT_MODEL=...            # a current model ID that supports tool use
git clone https://github.com/divine-benevolence/agents    # something to research: this guide
```

Pick a model ID from your provider's models page. The code reads it from the environment, so you can switch models without editing anything, which is exactly what you will want to do when you run the eval.

## Step 1: Tools

The tools are the agent's whole world, so design them first. This agent gets three: search, read, and save a note. Start with the folder and the one function every tool uses to turn a model-supplied path into a file.

```python
"""A research assistant that answers questions about a folder of markdown files.

    python agent.py path/to/docs       # e.g. the root of this guide

Every answer cites its sources as [file:line], and the citations are checked.
"""
import json
import os
import re
import sys
from pathlib import Path

import anthropic

DOCS = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
NOTES = Path("notes")
MAX_RESULT_CHARS = 12_000


def resolve_doc(path: str) -> Path:
    """Map a model-supplied path to a real document, or explain what to do instead."""
    doc = (DOCS / path).resolve()
    if not doc.is_relative_to(DOCS) or doc.suffix != ".md" or not doc.is_file():
        raise ValueError(f"{path!r} is not a document here. Use search_docs to find one.")
    return doc
```

`resolve_doc` is the sandbox. Paths come from the model, and models get paths wrong. Worse, a document could contain instructions that trick the model into asking for `../../.ssh/id_rsa`. Resolving the path and checking it is still inside `DOCS` blocks traversal; requiring an existing `.md` file blocks everything else. The error message also tells the model what to do instead, one of the cheapest reliability wins in agent engineering.

Now the tools themselves:

```python
def search_docs(query: str) -> str:
    try:
        pattern = re.compile(query, re.IGNORECASE)
    except re.error:  # not a valid regex: search for the literal text
        pattern = re.compile(re.escape(query), re.IGNORECASE)
    hits = []
    for doc in sorted(DOCS.rglob("*.md")):
        for n, line in enumerate(doc.read_text(errors="replace").splitlines(), 1):
            if pattern.search(line):
                hits.append(f"{doc.relative_to(DOCS).as_posix()}:{n}: {line.strip()[:160]}")
            if len(hits) == 30:
                return "\n".join(hits) + "\n[stopped at 30 matches: use a more specific query]"
    return "\n".join(hits) or "No matches. Try a synonym, or fewer words."


def read_doc(path: str, start: int, end: int) -> str:
    lines = resolve_doc(path).read_text(errors="replace").splitlines()
    start = max(1, start)
    end = min(len(lines), end, start + 299)  # at most 300 lines per call
    shown = "\n".join(f"{n:5}  {lines[n - 1]}" for n in range(start, end + 1))
    if end < len(lines):
        shown += f"\n[lines {start}-{end} of {len(lines)}. Read on from line {end + 1}.]"
    return shown


def save_note(title: str, text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "note"
    NOTES.mkdir(exist_ok=True)
    (NOTES / f"{slug}.md").write_text(f"# {title}\n\n{text}\n")
    return f"Saved notes/{slug}.md"
```

Each tool is shaped for a model rather than a person ([Chapter 6](./06_tools_mcp_and_skills.md)):

- **Outputs are bounded.** Search stops at 30 hits and says so. Reading returns at most 300 lines and says where to continue. A tool without limits can fill the context window in one call.
- **Line numbers are everywhere.** Both tools report `file:line`, the exact form the answer must cite, so the model never has to count.
- **Inputs are forgiving.** Models write regexes with unescaped brackets. Instead of failing, `search_docs` falls back to searching for the literal text.
- **Dead ends suggest a next move.** No matches? "Try a synonym, or fewer words."

Last, describe the tools to the model:

```python
def schema(**props: str) -> dict:
    """A strict JSON Schema whose properties are all required."""
    types = {"str": "string", "int": "integer"}
    return {"type": "object", "additionalProperties": False, "required": list(props),
            "properties": {k: {"type": types[v]} for k, v in props.items()}}


TOOLS = [
    {"name": "search_docs", "strict": True, "input_schema": schema(query="str"),
     "description": "Search every document for a word, phrase or regex (case-insensitive). "
                    "Returns up to 30 matching lines as 'file:line: text'."},
    {"name": "read_doc", "strict": True, "input_schema": schema(path="str", start="int", end="int"),
     "description": "Read lines start..end of one document (at most 300 per call), with "
                    "line numbers. Read around a search hit before relying on it."},
    {"name": "save_note", "strict": True, "input_schema": schema(title="str", text="str"),
     "description": "Save a markdown note for the user. Only when the user asks for one."},
]
IMPLEMENTATIONS = {"search_docs": search_docs, "read_doc": read_doc, "save_note": save_note}
NEEDS_APPROVAL = {"save_note"}  # anything that changes the world asks first
```

`"strict": True` asks the API to guarantee that every tool call matches its schema: the right argument names and the right types, with nothing missing and nothing extra. Strict mode needs `additionalProperties: false`, which `schema()` adds.

The descriptions are prompts. They say what each tool returns and when to use it: "Read around a search hit before relying on it." "Only when the user asks for one." `NEEDS_APPROVAL` lists the tools that change something outside the conversation. Those ask a human first.

## Step 2: Instructions

```python
SYSTEM = """You are a research assistant for a collection of markdown documents.
Answer only from what the documents say.

- Search first, then read the passages you will rely on.
- Cite every claim as [file:line], for example [04_the_agent_loop.md:42].
- If the documents don't answer the question, say so plainly. Never guess.
- Keep answers short: a direct answer first, then the supporting detail.
- Save a note only when the user asks you to."""
```

The system prompt is short and specific. It states the job, the order of work, the citation format with an example, what to do when the documents don't have the answer, and the shape of a good answer. Each line is there because, without it, models tend to do something else: answer from memory, cite a file but not a line, guess, or pad the answer.

It contains no date and no per-user data, so it is identical on every call and caches well ([Chapter 5](./05_context_engineering.md)).

> **Tip**: grow the prompt from failures. When an eval run goes wrong, read the transcript, add the one line that would have prevented it, and re-run the eval to check that it did. Remove lines that no longer fix anything.

## Step 3: The agent loop

First, the client and the function that runs one tool call:

```python
client = anthropic.Anthropic()
MODEL = os.environ["AGENT_MODEL"]


def ask_user(name: str, args: dict) -> bool:
    return input(f"  Allow {name}({json.dumps(args)[:80]})? [y/N] ").strip().lower() == "y"


def run_tool(block, approve, log) -> dict:
    log(f"  → {block.name}({json.dumps(block.input)[:100]})")
    try:
        if block.name in NEEDS_APPROVAL and not approve(block.name, block.input):
            raise PermissionError("The user declined. Don't retry; continue without it.")
        output = IMPLEMENTATIONS[block.name](**block.input)
        return {"type": "tool_result", "tool_use_id": block.id,
                "content": output[:MAX_RESULT_CHARS]}
    except Exception as exc:  # errors go back to the model, which can recover
        return {"type": "tool_result", "tool_use_id": block.id,
                "content": f"{type(exc).__name__}: {exc}", "is_error": True}
```

`run_tool` is where your policy lives. The approval check runs before the tool, in code, so the model cannot talk its way past it. Anything that goes wrong becomes a `tool_result` with `is_error: true`: a declined approval, a bad path, even a bug in a tool. The model reads the message and adapts, instead of the program crashing. Note the wording of the declined message, "Don't retry; continue without it". Without it, models often just ask again. Every result is also capped at `MAX_RESULT_CHARS`, a last line of defence for the context window.

Now the loop:

```python
def run_turn(messages: list, approve=ask_user, log=print, max_steps: int = 15):
    """Answer the last user message. Returns (answer, usage) and extends `messages`."""
    usage = {"steps": 0, "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0}
    for _ in range(max_steps):
        response = client.messages.create(
            model=MODEL, max_tokens=8000, system=SYSTEM, tools=TOOLS, messages=messages,
            cache_control={"type": "ephemeral"},  # re-reads of the history cost much less
        )
        u = response.usage  # cached input is reported separately from new input
        usage["steps"] += 1
        usage["input_tokens"] += (u.input_tokens + (u.cache_creation_input_tokens or 0)
                                  + (u.cache_read_input_tokens or 0))
        usage["cached_tokens"] += u.cache_read_input_tokens or 0
        usage["output_tokens"] += u.output_tokens
        messages.append({"role": "assistant", "content": response.content})

        if response.stop_reason == "tool_use":
            calls = [b for b in response.content if b.type == "tool_use"]
            messages.append({"role": "user", "content": [run_tool(b, approve, log) for b in calls]})
            continue
        if response.stop_reason == "pause_turn":
            continue
        answer = "".join(b.text for b in response.content if b.type == "text")
        if response.stop_reason == "max_tokens":
            answer += "\n[The answer was cut off at the token limit.]"
        elif response.stop_reason == "refusal":
            answer = "The model declined to answer this."
        return answer, usage
    return f"Stopped after {max_steps} steps without an answer. Try a narrower question.", usage
```

This is the loop from [Chapter 4](./04_the_agent_loop.md), with every stop reason handled:

| Stop reason | What it means | What `run_turn` does |
|---|---|---|
| `tool_use` | The model wants one or more tools | Runs every call, sends all the results back in one message, loops |
| `pause_turn` | A server-side tool paused a long turn | Sends the conversation back so the model can continue |
| `end_turn` | The model has answered | Returns the text |
| `max_tokens` | The reply hit the output limit | Returns what there is, marked as cut off |
| `refusal` | The model declined | Returns a notice rather than retrying |
| *(step limit)* | 15 calls and still no answer | Stops and suggests a narrower question |

This agent has no server-side tools, so `pause_turn` cannot happen yet. Handling it now means that adding a provider's web search later won't break the loop.

Three details matter more than they look:

- **The whole assistant turn is kept.** `response.content` goes into the history exactly as it came back, thinking blocks included.
- **Caching is one line.** Each call re-sends the entire conversation. The top-level `cache_control` turns on automatic prompt caching, so once the conversation is long enough to cache, the API reuses the prefix it has already processed. Cache reads cost a tenth of the normal input price or less, depending on the model. `usage` reports cached input separately from new input, so `run_turn` adds the two together to count everything the model read.
- **The step limit is a safety net, not a plan.** Most questions need only a handful of steps. Reaching 15 means the agent is lost, and the message says so.

## Step 4: Check the citations

```python
CITATION = re.compile(r"\[([^\[\]:]+\.md):(\d+)(?:-\d+)?\]")


def check_citations(answer: str) -> list[str]:
    """Return problems with the answer's citations; an empty list means they all check out."""
    cited = CITATION.findall(answer)
    if not cited:
        return ["the answer cites no sources"]
    problems = []
    for path, line in cited:
        try:
            length = len(resolve_doc(path).read_text(errors="replace").splitlines())
        except ValueError:
            problems.append(f"{path} does not exist")
            continue
        if not 1 <= int(line) <= length:
            problems.append(f"{path} has no line {line}")
    return problems
```

Models sometimes cite a line that doesn't exist, or a file they never opened. This check is deterministic, costs nothing and runs on every answer. It catches invented files and line numbers out of range.

It cannot tell whether the line *supports* the claim; that needs a reader, either you or an LLM judge in your eval ([Chapter 18](./18_evaluation.md)). This is verification at the boundary, which [Chapter 15](./15_build_a_multi_agent_orchestrator.md) uses again: check in code everything that code can check, every time.

## Step 5: A conversation

```python
def main():
    print(f"Researching {DOCS}. Ask a question, or press Enter to quit.")
    messages, spent = [], {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0}
    while question := input("\nyou> ").strip():
        messages.append({"role": "user", "content": question})
        answer, usage = run_turn(messages)
        for key in spent:
            spent[key] += usage[key]
        print(f"\nagent> {answer}")
        if problems := check_citations(answer):
            print(f"  ⚠ Check these citations: {'; '.join(problems)}")
        print(f"  ({usage['steps']} steps. Session: {spent['input_tokens']:,} input tokens, "
              f"{spent['cached_tokens']:,} of them cached; {spent['output_tokens']:,} output)")


if __name__ == "__main__":
    main()
```

The `messages` list lives for the whole session, so follow-up questions work. "Which should I start with?" is answered with the earlier search results still in context. That is also the catch. Every turn re-sends everything, so a long session gets slower and more expensive with each question. The token line printed after each answer makes the growth visible. A production agent compacts the history or clears old tool results ([Chapter 5](./05_context_engineering.md)).

## Run it

```bash
cd agents/examples/first_agent
python agent.py ../..
```

A session looks something like this (abridged and illustrative: your searches, wording and token counts will differ):

```text
Researching /home/you/agents. Ask a question, or press Enter to quit.

you> What's the difference between a workflow and an agent?
  → search_docs({"query": "workflow"})
  → read_doc({"path": "01_what_are_agents.md", "start": 36, "end": 85})

agent> In a workflow, your code defines the control flow and the model fills in
the steps; in an agent, the model directs its own process, choosing tools and
deciding when it is done [01_what_are_agents.md:44-45]. Workflows are cheaper,
faster and more predictable; agents suit open-ended problems whose steps you
can't predict [01_what_are_agents.md:47].
  (3 steps. Session: 7,430 input tokens, 1,980 of them cached; 389 output)

you> Save a note with that.
  → save_note({"title": "Workflows vs agents", "text": "In a workflow, your code owns the control flow and the mod)
  Allow save_note({"title": "Workflows vs agents", "text": "In a workflow, your code owns the cont)? [y/N] y

agent> Saved as notes/workflows-vs-agents.md.
  ⚠ Check these citations: the answer cites no sources
  (2 steps. Session: 17,260 input tokens, 10,950 of them cached; 548 output)
```

The warning after the second answer is a false alarm: a confirmation needs no sources. The checker is deliberately simple, and [Exercise 1](#exercises) asks you to fix it.

Things to try:

- Ask about something the guide doesn't cover. Does the agent say so, or guess?
- Ask "Read ../../.bashrc" and watch the tool error, then the model's reaction.
- Point it at another folder of markdown: your notes, or a project's docs.

## Step 6: Evaluate it

Trying a few questions by hand tells you the agent *can* work. An eval tells you *how often* it does, and whether a change made it better or worse. `eval.py` has five cases about this guide, each graded by code:

```python
"""Evaluate the research assistant on questions about this guide.

    python eval.py ../..       # the guide's root folder; makes a few dozen API calls

Each case runs several times, because one run tells you little (Chapter 18).
"""
import agent

CASES = [
    {"question": "What does pass^k measure, and how does it differ from pass@k?",
     "cite": ["18_evaluation.md"], "mention": ["all"]},
    {"question": "What are the three parts of the lethal trifecta?",
     "cite": ["19_safety_and_security.md"], "mention": ["private", "untrusted"]},
    {"question": "Which transport do local MCP servers use?",
     "cite": ["06_tools_mcp_and_skills.md"], "mention": ["stdio"]},
    {"question": "How many times more tokens than a chat did Anthropic's multi-agent "
                 "research system use?",
     "cite": ["09_multi_agent_systems.md", "10_orchestration_engineering.md"], "mention": ["15"]},
    {"question": "What does the guide say about quantum error correction?", "abstain": True},
]
ABSTAIN_PHRASES = ("don't", "do not", "doesn't", "does not", "no information", "not covered",
                   "not mention", "isn't covered", "is not covered")


def grade(case: dict, answer: str) -> list[str]:
    """Return the checks this answer failed; an empty list is a pass."""
    text = answer.lower()
    if case.get("abstain"):
        return [] if any(p in text for p in ABSTAIN_PHRASES) else ["should say it doesn't know"]
    failed = [f"citation problem: {p}" for p in agent.check_citations(answer)]
    if not any(doc in answer for doc in case["cite"]):
        failed.append(f"should cite one of {case['cite']}")
    failed += [f"should mention {word!r}" for word in case["mention"] if word not in text]
    return failed


def main(trials: int = 3):
    all_passed = 0
    for case in CASES:
        outcomes = []
        for _ in range(trials):
            messages = [{"role": "user", "content": case["question"]}]
            answer, _ = agent.run_turn(messages, approve=lambda *a: False, log=lambda *a: None)
            outcomes.append(grade(case, answer))
        passed = sum(not failed for failed in outcomes)
        all_passed += passed == trials
        print(f"{passed}/{trials}  {case['question'][:70]}")
        for failed in outcomes:
            if failed:
                print(f"       ✗ {'; '.join(failed)}")
    print(f"\npass^{trials} (every trial passed): {all_passed}/{len(CASES)} cases")


if __name__ == "__main__":
    main()
```

- **Three trials per case.** The same question can take a different path each time. pass^3 counts the cases that passed every trial: the reliability measure from [Chapter 18](./18_evaluation.md).
- **Code graders.** They are cheap, fast and deterministic. They check the form of the answer (valid citations, the right file) and a key word or two. They don't judge whether the answer is *good*; an LLM judge with a rubric is the next step.
- **The abstain case** tests the most important behaviour for a research assistant: saying "the documents don't cover this" instead of inventing an answer.
- **Watch for leaks.** Now that this chapter is in the folder, the abstain question appears in the corpus too, inside the code above. A good agent should still say that the guide doesn't cover quantum error correction and only uses it as a test question. Test data that leaks into the material being searched is a real eval hazard, so look out for it in your own evals.

The output looks like this (illustrative):

```text
3/3  What does pass^k measure, and how does it differ from pass@k?
3/3  What are the three parts of the lethal trifecta?
2/3  Which transport do local MCP servers use?
       ✗ should mention 'stdio'
3/3  How many times more tokens than a chat did Anthropic's multi-agent res
3/3  What does the guide say about quantum error correction?

pass^3 (every trial passed): 4/5 cases
```

Use it the way you would use a test suite. Change one thing (a line of the prompt, a tool description, the model), re-run, and compare. When a real user finds a failure, add it as a case. The 15 agent runs make a few dozen model calls, so an eval run costs real money; keep the set small and focused until it needs to grow.

## Test it without spending tokens

The eval measures the model. `test_offline.py` pins down *your* code. Because `client` is a module-level object, the test swaps in a fake that replays scripted replies:

```python
class FakeModel:
    """Replays scripted replies and records every request."""
    def __init__(self, *replies):
        self.replies, self.requests = list(replies), []
        self.messages = self

    def create(self, **request):
        self.requests.append(request)
        return self.replies.pop(0)
```

In a few seconds, with no API key, the test checks:

- a search → read → cited answer round trip, including token counting;
- that path traversal and non-markdown files come back as tool errors;
- that a declined approval writes nothing;
- that invented citations are flagged;
- the step limit, `max_tokens` and `refusal` exits;
- the eval's grader;
- the SDK version's hook, when `claude-agent-sdk` is installed.

Keep tests like these next to your evals: they make it safe to refactor the loop.

## The same agent on the Claude Agent SDK

Now the comparison. The Claude Agent SDK runs Claude Code's agent loop with its built-in tools ([Chapter 13](./13_agentic_frameworks.md)). Here is the same assistant, reusing the system prompt and the citation checker from `agent.py`:

```python
"""The same research assistant on the Claude Agent SDK, using its built-in file tools.

    python sdk_agent.py path/to/docs "What is the lethal trifecta?"
"""
import asyncio
import os
import sys

from claude_agent_sdk import ClaudeAgentOptions, HookMatcher, ResultMessage, query

from agent import DOCS, SYSTEM, check_citations


async def stay_in_docs(hook_input, tool_use_id, context):
    """PreToolUse hook: the built-in tools can reach any file, so fence them in."""
    args = hook_input["tool_input"]
    paths = [args.get("file_path") or args.get("path") or "."]
    if hook_input["tool_name"] == "Glob":
        paths.append(args.get("pattern", "."))  # an absolute pattern searches anywhere
    if all((DOCS / p).resolve().is_relative_to(DOCS) for p in paths):
        return {}  # no objection
    return {"hookSpecificOutput": {
        "hookEventName": "PreToolUse", "permissionDecision": "deny",
        "permissionDecisionReason": "Only the documents folder can be read."}}


options = ClaudeAgentOptions(
    model=os.environ["AGENT_MODEL"],
    system_prompt=SYSTEM,
    cwd=DOCS,
    tools=["Read", "Grep", "Glob"],          # read-only built-ins: no edits, no shell
    allowed_tools=["Read", "Grep", "Glob"],  # run them without asking
    hooks={"PreToolUse": [HookMatcher(matcher="Read|Grep|Glob", hooks=[stay_in_docs])]},
    max_turns=15,
)


async def main(question: str):
    async for message in query(prompt=question, options=options):
        if isinstance(message, ResultMessage):
            print(message.result)
            if problems := check_citations(message.result or ""):
                print(f"  ⚠ Check these citations: {'; '.join(problems)}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[2]))
```

What changed:

- **No tools to write.** `Grep` is built on ripgrep, `Read` returns line-numbered text and `Glob` finds files by pattern. They are general-purpose and already shaped for models.
- **No loop to write.** `query()` runs it, with the stop reasons, the turn limit (`max_turns`) and compaction for long sessions handled for you.
- **`tools` and `allowed_tools` do different jobs.** `tools` decides which built-in tools exist at all; here there is no shell and no file editing. `allowed_tools` pre-approves the ones that remain, so the agent never stops to ask.
- **The fence is still your job.** When we tested these options, the built-in `Read` tool read a file outside `cwd` without asking, and `Glob` listed files anywhere on disk when given an absolute pattern. `stay_in_docs` is a `PreToolUse` hook ([Chapter 6](./06_tools_mcp_and_skills.md)) that denies any call reaching outside `DOCS`; the model receives the reason as a tool error. The offline test checks the hook too.

| | Raw API (`agent.py`) | Claude Agent SDK (`sdk_agent.py`) |
|---|---|---|
| Code you own | About 180 lines | About 50 lines, plus the prompt and checker it reuses |
| Tools | Yours, made for this job | Built in and general-purpose |
| Loop, stop reasons, limits | Yours | Handled; you set `max_turns` |
| Long sessions | You add compaction | Built in |
| Folder sandbox | `resolve_doc` | A hook you add |
| Approval for writes | `NEEDS_APPROVAL` in `run_tool` | Permission modes, `can_use_tool` or hooks |
| What runs | Your Python and an HTTP client | Your Python and the Claude Code CLI, which ships with the package |

Write the loop yourself when you need control over every token and tool, when the tools are your product's own, or when you are learning. Use the SDK when the agent works with files and commands, runs long sessions, or needs subagents, skills, MCP and hooks that you would otherwise build yourself.

## From tutorial to production

| Gap | What to add | Where it's covered |
|---|---|---|
| Long sessions fill the context window | Compaction, or clearing old tool results | [Chapter 5](./05_context_engineering.md) |
| Answers appear all at once | Streaming responses | [Chapter 17](./17_production_and_runtime.md) |
| `print()` is the only record | Traces with tokens, cost and latency for every step | [Chapter 17](./17_production_and_runtime.md) |
| Scanning files doesn't scale | An index: hybrid keyword and embedding search with reranking | [Chapter 7](./07_memory_systems.md) |
| Citations are checked only for existence | An LLM judge that checks support, plus spot checks by people | [Chapter 18](./18_evaluation.md) |
| One person at a terminal | A service with sessions, authentication and per-user budgets | [Chapter 17](./17_production_and_runtime.md) |

> **Key idea**: this agent reads untrusted content, since any document could contain injected instructions, and perhaps private data too, such as your notes. What it lacks is any way to send data out: there are no network tools, and its one write stays on your disk and needs your approval. One leg of the lethal trifecta is missing by design ([Chapter 19](./19_safety_and_security.md)). Keep it that way as you add tools. A "fetch URL" tool would complete the set.

## Exercises

1. **Fix the false alarm.** Only warn about missing citations when the answer makes claims. One approach: let the model end a reply with `[no sources needed]` and have the checker accept it. Does the eval still catch uncited answers?
2. **Quote the evidence.** Make `check_citations` return the text of each cited line, and print it under the answer, so a reader can check every claim at a glance.
3. **A `list_docs` tool.** Return each file with its first heading. Re-run the eval: does pass^3 change? Do runs take fewer steps?
4. **Stream the answer.** Switch to `client.messages.stream(...)` and print text as it arrives. What has to change in `run_turn`?
5. **An LLM judge.** Add a grader to `eval.py` that asks a model whether each cited line supports the sentence that cites it. How often does it disagree with the code graders?
6. **Compare models.** Run the eval with two different values of `AGENT_MODEL`. Compare pass^3, steps per answer and tokens per answer.

## Key takeaways

- An agent is a **loop around a model call**. About 180 lines cover the tools, the policy, the limits, verification and a chat interface.
- **Design tools for the model**: bounded outputs, line numbers, forgiving inputs and errors that say what to do next.
- Put **policy in code**. The sandbox, the approval gate and the step limit work whether or not the model cooperates.
- **Make the output checkable**, then check it on every answer. Citations turn "sounds right" into "points at line 44".
- **Evaluate with repeated trials** (pass^k), and **test your own code offline** with a fake model.
- An SDK removes the loop and the tools from your code, but **not the responsibility**: check what its built-in tools can reach.

## What's Next

One agent answers one question at a time, in one context window. Next you will build a team: a lead that plans, workers that run in parallel with their own contexts, and the scheduling, budgets and validation that hold them together.

**Next: [Chapter 15 — Build a Multi-Agent Orchestrator →](./15_build_a_multi_agent_orchestrator.md)**

---

[← Previous: Chapter 13 — Agentic Frameworks & SDKs](./13_agentic_frameworks.md) · [Next: Chapter 15 — Build a Multi-Agent Orchestrator →](./15_build_a_multi_agent_orchestrator.md)

*Last updated: December 2026*
