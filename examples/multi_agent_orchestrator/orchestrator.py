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

# ---------------------------------------------------------------- Step 1: setup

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

# ------------------------------------------------------ Step 2: read-only tools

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

# ------------------------------------------------------------ Step 3: workers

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

# ------------------------------------------- Step 4: validate at the boundary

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

# ---------------------------------------------------- Step 5: the lead's plan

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

# ------------------------------------------- Step 6: schedule the task graph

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

# ------------------------------------------------------ Step 7: synthesis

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
