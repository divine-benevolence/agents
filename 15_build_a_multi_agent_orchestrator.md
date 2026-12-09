[← Back to Table of Contents](./README.md)

# Chapter 15 — Build a Multi-Agent Orchestrator

In [Chapter 14](./14_build_your_first_agent.md) you built one agent. Now you will build a small team: a **lead** that plans, a pool of **workers** that run in parallel, and the engineering that holds them together. Every idea from [Chapter 9](./09_multi_agent_systems.md) to [Chapter 11](./11_agent_swarms.md) shows up as working code: a task graph, effort scaling, delegation briefs, bounded fan-out, timeouts, retries, budgets, validation at the boundary and a trace.

The code talks to the Anthropic API directly, with no framework, so you can see every moving part. The complete program is about 440 lines, in [`examples/multi_agent_orchestrator/`](https://github.com/divine-benevolence/agents/tree/main/examples/multi_agent_orchestrator), with an offline test that needs no API key.

## What we're building

A **codebase research team**. You ask a question about a project ("How does authentication work, and where is it weakest?"). The lead splits it into tasks, workers explore the code in parallel with read-only tools, and the lead writes a report in which every claim cites `path:line`.

Why this project? It exercises every orchestration problem but is safe to run: the tools only read files, inside one folder. It needs no web access, and the answers are checkable, because citations either point at real lines or they don't.

<div class="diagram">
<div class="diagram-title">The orchestrator's pipeline</div>
<div class="flow">
  <div class="flow-node accent wide">🧭 Lead: plan <small>question → validated task graph (structured output)</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node orange wide">🗓️ Scheduler <small>runs ready tasks, at most 4 at a time, with timeouts, retries and budgets</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-h">
    <div class="flow-node blue">🔍 Worker t1 <small>own context, read-only tools</small></div>
    <div class="flow-node blue">🔍 Worker t2</div>
    <div class="flow-node blue">🔍 Worker t3 <small>gets t1's findings</small></div>
  </div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node green wide">✅ Boundary checks <small>parse JSON, verify every citation against the real files</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node accent wide">📝 Lead: synthesise <small>cited report, gaps named, not guessed</small></div>
</div>
</div>

| Concept | Where it shows up |
|---|---|
| Orchestrator–worker topology | A lead model plans and synthesises; worker loops explore |
| Task graph and critical path | `depends_on` in the plan; the scheduler starts tasks as their inputs finish |
| Effort scaling | The planning prompt ties the task count to the question; code caps it |
| Delegation briefs | `brief()`: objective, scope, budget and upstream context |
| Context isolation | Each worker has its own conversation; only compact JSON flows back |
| Bounded fan-out | A semaphore caps parallel workers |
| Failure design | Timeouts, retries for transient errors only, skip on failed dependencies |
| Budgets | Per-worker step and token limits, plus one run-wide token ledger |
| Validation at boundaries | Plan checks (ids, dependencies, cycles) and citation checks |
| Observability | One JSON line per event in `trace.jsonl` |

## Prerequisites

```bash
pip install anthropic             # Python 3.10+
ant auth login                    # Anthropic's CLI sign-in; or: export ANTHROPIC_API_KEY=...
export LEAD_MODEL=...             # a strong model for planning and synthesis
export WORKER_MODEL=...           # a faster, cheaper model for the workers
```

Pick current model IDs from your provider's models page. A common split is the most capable model as the lead and a fast, cheap one for workers: workers do most of the calls, so their price dominates the bill. The code reads both from the environment, so you can change them without editing anything.

## Step 1: Setup, limits and a trace

Start with the limits. Every number below is a decision you would otherwise make by accident. Without them, one confused worker can loop until it has spent your whole budget.

```python
"""A small multi-agent orchestrator: a lead plans a task graph, workers explore
a project in parallel with read-only tools, and the lead writes the report.

Usage:
    export LEAD_MODEL=...    # a strong model for planning and synthesis
    export WORKER_MODEL=...  # a faster, cheaper model for workers
    python orchestrator.py "How does authentication work here?" path/to/project
"""
import asyncio
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import anthropic

LEAD_MODEL = os.environ["LEAD_MODEL"]
WORKER_MODEL = os.environ["WORKER_MODEL"]

client = anthropic.AsyncAnthropic()   # retries rate limits and 5xx errors for you

MAX_TASKS = 6               # hard cap on the plan, whatever the lead asks for
MAX_PARALLEL = 4            # workers running at once
WORKER_TIMEOUT_S = 300      # wall-clock limit per worker attempt
WORKER_MAX_STEPS = 12       # model calls per worker
WORKER_MAX_TOKENS = 200_000 # tokens per worker, all steps together
RUN_MAX_TOKENS = 1_000_000  # tokens for the whole run

ROOT = Path(".").resolve()  # set from the command line in main()
START = time.monotonic()
TRACE = open("trace.jsonl", "a", encoding="utf-8")


def log(event: str, **data) -> None:
    """One line for humans, one JSON line in trace.jsonl for later analysis."""
    t = round(time.monotonic() - START, 1)
    print(f"[{t:6.1f}s] {event} " + " ".join(f"{k}={v}" for k, v in data.items()))
    TRACE.write(json.dumps({"t": t, "event": event, **data}) + "\n")
    TRACE.flush()


def tokens(usage) -> int:
    return (usage.input_tokens + usage.output_tokens
            + (usage.cache_read_input_tokens or 0)
            + (usage.cache_creation_input_tokens or 0))


class Ledger:
    """Shared token counter, so the whole run has one budget."""
    def __init__(self) -> None:
        self.total = 0

    def add(self, n: int) -> None:
        self.total += n

    @property
    def exhausted(self) -> bool:
        return self.total >= RUN_MAX_TOKENS


LEDGER = Ledger()
```

Three things here recur in every production orchestrator:

- **Hard limits in code**, not in prompts. A prompt can *ask* the lead for at most six tasks; only code can *guarantee* it.
- **One ledger for the whole run.** Per-worker limits stop one runaway worker, but only a shared budget stops a plan with too many workers.
- **A machine-readable trace.** When a run goes wrong, `trace.jsonl` tells you which worker did what, in which order, and at what cost. You can't debug parallel agents from the final answer alone.

> **Tip**: `tokens()` counts cached input as well as fresh input. That measures how much context the workers *process*, which is what the budget limits. For cost in dollars, price cached and uncached tokens separately: cache reads are much cheaper.

## Step 2: Read-only, sandboxed tools

Workers get three tools: list files, read a file, and search contents. They are deliberately **read-only**. A team of parallel agents that can also write files needs isolation (a worktree or container each) and merge logic, which is a different tutorial ([Chapter 11](./11_agent_swarms.md) shows how swarms handle it).

```python
def _inside(path: Path) -> bool:
    return path.resolve().is_relative_to(ROOT)


def _files(pattern: str):
    for p in ROOT.glob(pattern):
        if p.is_file() and _inside(p) and ".git" not in p.parts:
            yield p


def list_files(pattern: str) -> str:
    names = sorted(str(p.relative_to(ROOT)) for p in _files(pattern))
    if not names:
        return "No files match."
    more = f"\n[{len(names) - 200} more not shown; use a narrower pattern]" if len(names) > 200 else ""
    return "\n".join(names[:200]) + more


def read_file(path: str) -> str:
    p = ROOT / path
    if not _inside(p):
        raise ValueError(f"{path} is outside the project")
    text = p.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    numbered = "\n".join(f"{i:5}  {line}" for i, line in enumerate(lines[:800], 1))
    if len(lines) > 800:
        numbered += f"\n[truncated: {len(lines)} lines in total]"
    return numbered


def search(pattern: str, glob: str) -> str:
    rx = re.compile(pattern)
    hits = []
    for p in _files(glob):
        try:
            for i, line in enumerate(p.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                if rx.search(line):
                    hits.append(f"{p.relative_to(ROOT)}:{i}: {line.strip()[:200]}")
                    if len(hits) == 50:
                        return "\n".join(hits) + "\n[stopped at 50 matches]"
        except OSError:
            continue
    return "\n".join(hits) or "No matches."


TOOL_FUNCTIONS = {"list_files": list_files, "read_file": read_file, "search": search}


def _tool(name: str, description: str, **params: str) -> dict:
    return {
        "name": name,
        "description": description,
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {k: {"type": "string", "description": v} for k, v in params.items()},
            "required": list(params),
            "additionalProperties": False,
        },
    }


TOOLS = [
    _tool("list_files", "List project files matching a glob pattern, relative to the project root.",
          pattern="Glob such as 'src/**/*.py', or '**/*' for everything"),
    _tool("read_file", "Read a text file. Lines are numbered so you can cite them as path:line.",
          path="Path relative to the project root"),
    _tool("search", "Search file contents with a regular expression. Returns path:line: text.",
          pattern="Python regular expression", glob="Glob limiting which files to search, e.g. '**/*.ts'"),
]


def run_tool(block) -> dict:
    """Run one tool call. Errors go back to the model as data, not exceptions."""
    try:
        output = TOOL_FUNCTIONS[block.name](**block.input)
        return {"type": "tool_result", "tool_use_id": block.id, "content": output}
    except Exception as e:  # bad path, bad regex, unknown tool...
        return {"type": "tool_result", "tool_use_id": block.id,
                "content": f"Error: {e}", "is_error": True}
```

Look at what each tool does beyond its happy path:

- **Sandboxing**: every path is resolved and checked against `ROOT`, so `../../etc/passwd` fails, and symlinks pointing outside the project are filtered out.
- **Output caps**: 200 file names, 800 lines and 50 matches, each with a note that says what was cut and how to narrow the request. A tool that returns a megabyte of text wrecks the worker's context ([Chapter 5](./05_context_engineering.md)).
- **Line numbers** in `read_file` and `search` output, because we will ask for `path:line` citations and then check them.
- **Errors are data.** `run_tool` turns any exception into a `tool_result` with `is_error: true`. The model reads the error and corrects itself, rather than crashing the run.
- **`strict: True`** on each tool guarantees that arguments match the schema.

## Step 3: The worker loop

A worker is the agent loop from [Chapter 4](./04_the_agent_loop.md) with three additions: a **brief** instead of a chat message, a **structured result**, and **budgets**.

First the result shape and the brief:

```python
WORKER_SYSTEM = """You are a research worker in a team investigating a software project.
You get one task brief. Use the tools to gather evidence, then stop.
- Every finding needs evidence as path:line, taken from tool output you actually saw.
- Stay inside your brief's scope. Put anything else under open_questions.
- When you have enough evidence, reply with the JSON result and nothing else."""

RESULT_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "findings": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "claim": {"type": "string"},
                "evidence": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["claim", "evidence"],
            "additionalProperties": False,
        }},
        "open_questions": {"type": "array", "items": {"type": "string"}},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
    },
    "required": ["summary", "findings", "open_questions", "confidence"],
    "additionalProperties": False,
}


@dataclass
class Result:
    task_id: str
    ok: bool
    output: dict | None = None
    error: str | None = None
    tokens: int = 0
    steps: int = 0


def brief(task: dict, upstream: dict[str, Result]) -> str:
    parts = [
        f"Objective: {task['objective']}",
        f"Scope: {task['scope']}",
        f"Budget: at most {WORKER_MAX_STEPS} steps. Prefer search over reading whole files.",
    ]
    for dep in task["depends_on"]:
        out = upstream[dep].output
        parts.append(f"Context from task {dep}:\n{json.dumps(out, indent=1)}")
    return "\n\n".join(parts)
```

The brief is the [delegation brief](./10_orchestration_engineering.md) from Chapter 10 in code: objective, scope, budget, and the findings of any task it depends on. Note what does *not* go in: the upstream workers' full transcripts. Only their compact JSON results flow downstream, so each worker starts with a clean, small context.

Now the loop itself:

```python
async def run_worker(task: dict, upstream: dict[str, Result]) -> Result:
    messages = [{"role": "user", "content": brief(task, upstream)}]
    used, nudged = 0, False
    for step in range(1, WORKER_MAX_STEPS + 1):
        response = await client.messages.create(
            model=WORKER_MODEL,
            max_tokens=8000,
            system=WORKER_SYSTEM,
            tools=TOOLS,
            output_config={"format": {"type": "json_schema", "schema": RESULT_SCHEMA}},
            cache_control={"type": "ephemeral"},  # each step re-sends the history; cache it
            messages=messages,
        )
        n = tokens(response.usage)
        used += n
        LEDGER.add(n)
        calls = [b for b in response.content if b.type == "tool_use"]
        log("step", task=task["id"], step=step, stop=response.stop_reason,
            tools=",".join(b.name for b in calls) or "-", tokens=n)

        if response.stop_reason == "refusal":
            return Result(task["id"], False, error="the model declined this task", tokens=used, steps=step)
        if response.stop_reason == "max_tokens":
            return Result(task["id"], False, error="answer was cut off at max_tokens", tokens=used, steps=step)
        if not calls:  # end_turn: the final answer
            return finish(task, response, used, step)

        messages.append({"role": "assistant", "content": response.content})
        # File I/O runs in threads, so one slow search doesn't stall the other workers.
        results = list(await asyncio.gather(*(asyncio.to_thread(run_tool, b) for b in calls)))
        if not nudged and (used > WORKER_MAX_TOKENS or step == WORKER_MAX_STEPS - 1):
            # Text after the tool results: a one-time nudge that the budget is spent.
            nudged = True
            results.append({"type": "text", "text":
                "Budget reached. Do not call more tools. Reply now with the JSON result, "
                "using the evidence you already have and listing gaps as open_questions."})
        messages.append({"role": "user", "content": results})

    return Result(task["id"], False, error=f"no answer after {WORKER_MAX_STEPS} steps", tokens=used, steps=step)
```

Walk through each branch:

- **`output_config` with a JSON schema** makes the worker's final answer valid JSON in a fixed shape, so the orchestrator can parse it without guessing.
- **`cache_control`** turns on automatic prompt caching. Each step re-sends the whole conversation, so without caching a 12-step worker pays for its early context 12 times.
- **`refusal`** and **`max_tokens`** are failures for *this task only*. The worker returns a failed `Result`, and the scheduler decides what that means for everything else.
- **No tool calls** means the model has answered, so we parse and check the result.
- **Tools run in threads** (`asyncio.to_thread`). The file functions are ordinary blocking code; called directly, one slow search would freeze the event loop and every other worker with it. Several tool calls from one step also run concurrently.
- **The budget nudge.** When the worker is about to run out of steps or tokens, a short text block goes in *after* the tool results: answer now with what you have. Without it, a diligent worker spends its last step on one more search and returns nothing.

> **Remember**: append `response.content` to the history exactly as it came back, thinking blocks included. Rebuilding the assistant turn from just the text and tool calls breaks the model's chain of reasoning across steps.

## Step 4: Validate at the boundary

Workers sometimes cite lines they never read. Catch that where results cross into the orchestrator, before the lead builds on them:

```python
CITATION = re.compile(r"^(?P<path>[^:]+):(?P<line>\d+)")


def citation_ok(ref: str) -> bool:
    m = CITATION.match(ref.strip())
    if not m:
        return False
    p = ROOT / m["path"]
    if not (_inside(p) and p.is_file()):
        return False
    n_lines = len(p.read_text(encoding="utf-8", errors="ignore").splitlines())
    return 1 <= int(m["line"]) <= n_lines


def finish(task: dict, response, used: int, step: int) -> Result:
    text = next((b.text for b in response.content if b.type == "text"), "")
    try:
        output = json.loads(text)
    except json.JSONDecodeError:
        return Result(task["id"], False, error="final answer was not valid JSON", tokens=used, steps=step)
    # Check every citation against the real files. Invented evidence is a common failure.
    for f in output["findings"]:
        f["verified"] = bool(f["evidence"]) and all(citation_ok(r) for r in f["evidence"])
    bad = sum(not f["verified"] for f in output["findings"])
    log("done", task=task["id"], findings=len(output["findings"]), unverified=bad)
    return Result(task["id"], True, output=output, tokens=used, steps=step)
```

Each finding gets a `verified` flag, true only if every citation names a real file inside the project and a line that exists. It is a cheap check, and it catches the most common way worker errors leak into a confident-sounding report. Real systems add domain checks here: run the tests, re-fetch the source, or ask a second model to confirm.

## Step 5: The lead's plan

The lead turns the question into a task graph. Structured output guarantees the *shape* of the plan; `validate_plan` checks its *logic*.

```python
PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "reasoning": {"type": "string"},
        "tasks": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "objective": {"type": "string"},
                "scope": {"type": "string"},
                "depends_on": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["id", "objective", "scope", "depends_on"],
            "additionalProperties": False,
        }},
    },
    "required": ["reasoning", "tasks"],
    "additionalProperties": False,
}

LEAD_PLAN_SYSTEM = f"""You are the lead of a team of research agents investigating a software project.
Split the user's question into independent tasks for workers who explore the code in parallel.
- Scale effort to the question: 1 task for a narrow question, 2-3 for a comparison,
  at most {MAX_TASKS} for a broad audit. Fewer, well-scoped tasks beat many vague ones.
- Give each task a distinct scope (directories, files or concerns) so workers don't overlap.
- Use depends_on only when a task truly needs another task's findings first.
  Every dependency adds to the time the whole run takes.
- Use short ids such as t1, t2."""
```

The planning prompt carries the [effort-scaling](./10_orchestration_engineering.md) rules from Chapter 10. Left alone, models tend to over-decompose: they create eight tasks for a question that needed two. The prompt also warns that every dependency lengthens the critical path.

Next, the checks a plan must pass before anything runs:

```python
def validate_plan(plan: dict) -> list[str]:
    tasks = plan["tasks"]
    ids = [t["id"] for t in tasks]
    errors = []
    if not 1 <= len(tasks) <= MAX_TASKS:
        errors.append(f"plan has {len(tasks)} tasks; it must have 1 to {MAX_TASKS}")
    if len(set(ids)) != len(ids):
        errors.append("task ids must be unique")
    for t in tasks:
        for d in t["depends_on"]:
            if d not in ids:
                errors.append(f"{t['id']} depends on unknown task {d}")
    # Cycle check (Kahn's algorithm): repeatedly remove tasks with no open dependencies.
    remaining = {t["id"]: set(t["depends_on"]) & set(ids) for t in tasks}
    while True:
        ready = [i for i, deps in remaining.items() if not deps]
        if not ready:
            break
        for i in ready:
            del remaining[i]
        for deps in remaining.values():
            deps.difference_update(ready)
    if remaining:
        errors.append(f"dependency cycle among {sorted(remaining)}")
    return errors
```

Unknown dependencies and cycles are the two ways a task graph deadlocks, and both are cheap to detect before you spend a token on workers. Kahn's algorithm repeatedly removes tasks with no open dependencies; anything left over is part of a cycle.

Finally, the call to the lead, with one round of self-correction:

```python
async def ask_lead(system: str, content: str, schema: dict | None = None):
    kwargs = {"output_config": {"format": {"type": "json_schema", "schema": schema}}} if schema else {}
    response = await client.messages.create(
        model=LEAD_MODEL, max_tokens=16000, system=system,
        messages=[{"role": "user", "content": content}], **kwargs,
    )
    LEDGER.add(tokens(response.usage))
    if response.stop_reason == "refusal":
        raise RuntimeError("the lead model declined the request")
    if response.stop_reason == "max_tokens":
        raise RuntimeError("the lead's answer was cut off at max_tokens")
    return next((b.text for b in response.content if b.type == "text"), "")


async def make_plan(question: str) -> dict:
    content = f"Question: {question}\n\nProject files:\n{list_files('**/*')}"
    for attempt in range(2):
        plan = json.loads(await ask_lead(LEAD_PLAN_SYSTEM, content, PLAN_SCHEMA))
        errors = validate_plan(plan)
        if not errors:
            return plan
        log("plan_rejected", errors="; ".join(errors))
        content += f"\n\nYour previous plan was invalid: {'; '.join(errors)}. Fix it."
    raise RuntimeError(f"no valid plan after 2 attempts: {errors}")
```

When validation fails, the errors go back to the lead as feedback ("t3 depends on unknown task t9") and it gets one more try. Specific error messages make the retry work; a bare "invalid plan" rarely does.

## Step 6: Schedule the task graph

This is the heart of the orchestrator: start each task as soon as its dependencies finish, never run more than `MAX_PARALLEL` at once, and contain failures.

```python
TRANSIENT = (asyncio.TimeoutError, anthropic.APIConnectionError,
             anthropic.RateLimitError, anthropic.InternalServerError)


async def attempt(task: dict, results: dict[str, Result], gate: asyncio.Semaphore) -> Result:
    async with gate:
        for n in range(2):  # one retry, for transient failures only
            try:
                return await asyncio.wait_for(run_worker(task, results), WORKER_TIMEOUT_S)
            except TRANSIENT as e:
                log("retry" if n == 0 else "gave_up", task=task["id"], error=type(e).__name__)
                if n == 0:
                    await asyncio.sleep(2)
        return Result(task["id"], False, error="failed twice with transient errors")


async def run_graph(tasks: list[dict]) -> dict[str, Result]:
    gate = asyncio.Semaphore(MAX_PARALLEL)
    waiting = {t["id"]: t for t in tasks}
    running: dict[asyncio.Task, str] = {}
    results: dict[str, Result] = {}

    while waiting or running:
        progressed = True
        while progressed:  # repeat: skipping one task can make its dependants skippable
            progressed = False
            for tid, task in list(waiting.items()):
                deps = task["depends_on"]
                failed = [d for d in deps if d in results and not results[d].ok]
                if failed or LEDGER.exhausted:
                    # Don't run work whose inputs are missing, or once the run budget is spent.
                    reason = f"depends on failed {failed}" if failed else "run budget spent"
                    results[tid] = Result(tid, False, error="skipped: " + reason)
                    del waiting[tid]
                    log("skip", task=tid, reason=reason)
                    progressed = True
                elif all(d in results for d in deps):
                    del waiting[tid]
                    running[asyncio.create_task(attempt(task, results, gate))] = tid
                    log("start", task=tid)
        if not running:
            break
        done, _ = await asyncio.wait(running, return_when=asyncio.FIRST_COMPLETED)
        for fut in done:
            tid = running.pop(fut)
            results[tid] = fut.result()
            if not results[tid].ok:
                log("failed", task=tid, error=results[tid].error)
    return results
```

The scheduler makes four policy decisions. Each is worth thinking about for your own system:

1. **Start tasks as soon as their inputs are ready**, not in waves. `asyncio.wait(..., FIRST_COMPLETED)` wakes up whenever any worker finishes, so a fast task never waits for a slow one it doesn't depend on. The run then takes as long as its critical path, not the sum of its waves.
2. **Retry only transient failures.** A timeout, a dropped connection or a rate limit may succeed on retry. A refusal or an unparseable answer will probably fail the same way again, so retrying it just burns tokens. (The SDK already retries rate limits and server errors with backoff; this retry covers a whole worker run.)
3. **Skip dependants of failed tasks.** Running t3 without t2's findings would produce a confident answer built on nothing. The inner loop repeats so a skip propagates down the whole chain (t2 failed, so t3 is skipped, so t4 is skipped) in one pass.
4. **Stop launching when the run budget is spent.** Running tasks finish; queued ones are skipped and reported as gaps.

> **Warning**: `asyncio.wait_for` cancels a worker that exceeds its timeout. Its tokens are already spent and stay in the ledger, but its partial work is lost. For long-running workers in production, checkpoint progress so a retry can resume rather than restart ([Chapter 17](./17_production_and_runtime.md)).

## Step 7: Synthesis

The lead now writes the answer from the workers' compact results, with explicit instructions about unverified claims and failed tasks:

```python
LEAD_SYNTH_SYSTEM = """You are the lead of a research team. Write the final answer to the user's
question from your workers' findings.
- Use only the findings provided. Cite evidence as path:line.
- Findings marked "verified": false have citations that did not check out; treat them as unconfirmed.
- Where workers disagree, say so. Where tasks failed, name the gap rather than guessing.
- Lead with the direct answer, then the supporting detail."""


async def synthesize(question: str, results: dict[str, Result]) -> str:
    ok = {tid: r.output for tid, r in results.items() if r.ok}
    failed = {tid: r.error for tid, r in results.items() if not r.ok}
    content = (f"Question: {question}\n\nWorker findings:\n{json.dumps(ok, indent=1)}"
               f"\n\nTasks that failed:\n{json.dumps(failed, indent=1) if failed else 'none'}")
    return await ask_lead(LEAD_SYNTH_SYSTEM, content)


async def main(question: str, root: str) -> None:
    global ROOT
    ROOT = Path(root).resolve()
    plan = await make_plan(question)
    log("plan", tasks=len(plan["tasks"]))
    for t in plan["tasks"]:
        print(f"   {t['id']}: {t['objective']}  (after: {', '.join(t['depends_on']) or 'nothing'})")

    results = await run_graph(plan["tasks"])
    report = await synthesize(question, results)

    print("\n" + report)
    ok = sum(r.ok for r in results.values())
    log("finished", tasks_ok=f"{ok}/{len(results)}", total_tokens=LEDGER.total)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    asyncio.run(main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "."))
```

The synthesis prompt asks for honesty about gaps. If the "session handling" task failed, the report should say "session handling was not examined", not fill the hole with a plausible guess. The lead only sees findings and errors, never raw transcripts, so its own context stays small however many workers ran.

## Run it

```bash
python orchestrator.py "How does authentication work, and where is it weakest?" ~/code/my-app
```

You will see the plan, then interleaved worker steps as they run in parallel, then the report. The log looks something like this (abridged and illustrative; your tasks, timings and numbers will differ):

```text
[   6.2s] plan tasks=3
   t1: Map the login and token issuance flow  (after: nothing)
   t2: Review password storage and reset  (after: nothing)
   t3: Assess token validation in API middleware  (after: t1)
[   6.2s] start task=t1
[   6.2s] start task=t2
[   9.8s] step task=t1 step=1 stop=tool_use tools=search,list_files tokens=4811
[  10.4s] step task=t2 step=1 stop=tool_use tools=search tokens=4502
...
[  48.0s] done task=t1 findings=4 unverified=0
[  48.0s] start task=t3
...
[  97.5s] finished tasks_ok=3/3 total_tokens=391204
```

Then open `trace.jsonl`. Questions worth asking of any run:

- Which task was on the **critical path**, and did dependencies make it longer than it needed to be?
- Did any worker hit the **step limit** or get the budget nudge? Its brief was probably too broad.
- How many findings were **unverified**? A high count means the worker prompt or the model choice needs work.
- Did two workers **overlap**, reading the same files for the same reason? The scopes in the plan need to be sharper.

## Test it without spending tokens

Orchestration logic (scheduling, retries, skips, validation) is ordinary code and deserves ordinary tests. Because the client is a module-level object, a test can swap in a scripted fake:

```python
import orchestrator as o

class FakeMessages:
    async def create(self, **request):
        ...  # inspect the request, return a scripted reply

o.client = SimpleNamespace(messages=FakeMessages())
```

The repository's [`test_offline.py`](https://github.com/divine-benevolence/agents/blob/main/examples/multi_agent_orchestrator/test_offline.py) does exactly this. In about three seconds, with no API key, it checks that an invalid plan is rejected and repaired, that a refusal skips its whole dependency chain, that a timed-out worker is retried, that path traversal is blocked, that a bad regex comes back as a tool error, and that an invented citation is flagged. Keep tests like these next to your evals ([Chapter 18](./18_evaluation.md)): evals measure the *model's* behaviour; these tests pin down *yours*.

## From tutorial to production

This orchestrator is honest about its limits. Before running something like it for real users, you would add:

| Gap | What to add | Where it's covered |
|---|---|---|
| State lives in memory | Durable execution or checkpoints, so a crash resumes rather than restarts | [Chapter 17](./17_production_and_runtime.md) |
| Print-and-JSONL tracing | OpenTelemetry spans per worker and per model call | [Chapter 10](./10_orchestration_engineering.md), [Chapter 17](./17_production_and_runtime.md) |
| Token budget only | Cost in dollars per run, per user and per day, with alerts | [Chapter 17](./17_production_and_runtime.md) |
| No quality measurement | An eval set of questions with known answers; track citation accuracy over time | [Chapter 18](./18_evaluation.md) |
| Read-only tools | For write tools: sandboxes, approvals and the lethal-trifecta check | [Chapter 19](./19_safety_and_security.md) |
| Fixed plan | Let the lead re-plan after seeing results (the Magentic-One progress ledger) | [Chapter 10](./10_orchestration_engineering.md) |

## Exercises

1. **Re-planning.** After the first wave of results, ask the lead whether the question is answered. If not, let it add up to two follow-up tasks. Stop after one extra round.
2. **A verifier worker.** Add a final task that receives every finding and checks the three most important claims by reading the cited lines itself. Compare reports with and without it.
3. **Critical-path report.** From `trace.jsonl`, compute each task's start and end time and print the critical path. Then change the plan prompt to discourage dependencies and see whether runs get faster.
4. **Web research.** Replace the file tools with a search tool (your own, or a provider's server-side web search) and turn it into a deep-research orchestrator. What new failure modes appear?
5. **Cost tuning.** Run the same five questions with three different worker models. Plot tokens, time and unverified findings for each. Which is cheapest at acceptable quality?

## Key takeaways

- An orchestrator is mostly **ordinary engineering** around a few model calls: a scheduler, limits, validation and a trace.
- Put guarantees in **code**: caps on tasks, steps, tokens and parallelism, and plan validation before any work starts.
- Workers get a **brief**, not a conversation, and return **compact structured results**; transcripts stay isolated.
- Start tasks as soon as their inputs are ready, **retry only transient failures**, and **skip** work whose inputs failed.
- **Verify at the boundary**: checking citations against real files is cheap and catches invented evidence.
- Test the orchestration logic **offline** with a fake client; measure the model's behaviour with **evals**.

## What's Next

You have now built a single agent and a team. Next we step back and catalogue the patterns that keep recurring in both, from prompt chaining to evaluator–optimizer loops, and how to pick the simplest one that works.

**Next: [Chapter 16 — Agentic Design Patterns →](./16_agentic_design_patterns.md)**

---

[← Previous: Chapter 14 — Build Your First Agent](./14_build_your_first_agent.md) · [Next: Chapter 16 — Agentic Design Patterns →](./16_agentic_design_patterns.md)

*Last updated: December 2026*
