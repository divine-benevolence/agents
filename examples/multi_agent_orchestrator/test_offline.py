"""Test the orchestrator's control flow without an API key or any spend.

A scripted fake stands in for the API client, so every run is fast and
deterministic. It checks the parts that break in real systems: plan validation,
parallel scheduling, refusals, cascading skips, timeouts with retry, tool
errors, path sandboxing and citation checks.

    python test_offline.py
"""
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace as NS

HERE = Path(__file__).resolve().parent
WORK = Path(tempfile.mkdtemp())
os.chdir(WORK)                                    # trace.jsonl goes here
os.environ.update(LEAD_MODEL="fake-lead", WORKER_MODEL="fake-worker")
os.environ.setdefault("ANTHROPIC_API_KEY", "not-used")
sys.path.insert(0, str(HERE))
import orchestrator as o  # noqa: E402

# A tiny project for the workers to explore.
project = WORK / "project"
(project / "src").mkdir(parents=True)
(project / "src" / "auth.py").write_text(
    "import jwt\n\n"
    "def login(user, password):\n"
    "    token = jwt.encode({'user': user}, 'hard-coded-secret')\n"
    "    return token\n")

PLAN_WITH_ERROR = {"reasoning": "-", "tasks": [
    {"id": "t1", "objective": "x", "scope": "x", "depends_on": ["missing"]}]}
PLAN = {"reasoning": "Split by concern.", "tasks": [
    {"id": "t1", "objective": "Find the login code", "scope": "src", "depends_on": []},
    {"id": "t2", "objective": "REFUSE this one", "scope": "src", "depends_on": []},
    {"id": "t4", "objective": "Runs after t3", "scope": "src", "depends_on": ["t3"]},
    {"id": "t3", "objective": "Runs after t2", "scope": "src", "depends_on": ["t2"]},
    {"id": "t5", "objective": "SLOW the first time", "scope": "src", "depends_on": []},
    {"id": "t6", "objective": "Build on t1", "scope": "src", "depends_on": ["t1"]},
]}
ANSWER = {"summary": "Login signs a JWT with a hard-coded secret.",
          "findings": [{"claim": "The JWT secret is hard-coded", "evidence": ["src/auth.py:4"]},
                       {"claim": "An invented claim", "evidence": ["src/nowhere.py:9"]}],
          "open_questions": [], "confidence": "high"}


def reply(content, stop):
    usage = NS(input_tokens=1000, output_tokens=200,
               cache_read_input_tokens=None, cache_creation_input_tokens=0)
    return NS(content=content, stop_reason=stop, usage=usage)


def text(t):
    return NS(type="text", text=t)


def call(id, name, **args):
    return NS(type="tool_use", id=id, name=name, input=args)


class FakeMessages:
    def __init__(self):
        self.slow_once = True

    async def create(self, **kw):
        first = kw["messages"][0]["content"]
        if kw["model"] == "fake-lead":
            if "output_config" not in kw:                      # synthesis
                return reply([text("Final report.")], "end_turn")
            plan = PLAN if "was invalid" in first else PLAN_WITH_ERROR
            return reply([text(json.dumps(plan))], "end_turn")

        steps_so_far = sum(m["role"] == "assistant" for m in kw["messages"])
        if "REFUSE" in first:
            return reply([], "refusal")
        if "SLOW" in first and self.slow_once:
            self.slow_once = False
            await asyncio.sleep(5)                              # longer than the timeout
        if steps_so_far == 0:
            return reply([call("c1", "search", pattern=r"jwt\.", glob="**/*.py"),
                          call("c2", "read_file", path="../../etc/passwd"),
                          call("c3", "search", pattern="([", glob="**/*")], "tool_use")
        results = kw["messages"][-1]["content"]
        assert "src/auth.py:4" in results[0]["content"]            # search worked
        assert results[1]["is_error"] and "outside" in results[1]["content"]  # sandboxed
        assert results[2]["is_error"]                               # bad regex reported
        if "Build on t1" in first:
            assert "Context from task t1" in first                  # upstream context passed
        return reply([text(json.dumps(ANSWER))], "end_turn")


o.client = NS(messages=FakeMessages())
o.WORKER_TIMEOUT_S = 1
asyncio.run(o.main("How does login work?", str(project)))

events = [json.loads(line) for line in open(WORK / "trace.jsonl")]
by_kind = lambda kind: {e["task"]: e for e in events if e["event"] == kind}  # noqa: E731
assert any(e["event"] == "plan_rejected" for e in events), "bad plan should be rejected"
assert set(by_kind("skip")) == {"t3", "t4"}, "failure should cascade to dependants"
assert "t5" in by_kind("retry"), "timeout should be retried"
assert set(by_kind("done")) == {"t1", "t5", "t6"}
assert by_kind("done")["t1"]["unverified"] == 1, "invented citation should be caught"
assert events[-1]["tasks_ok"] == "3/6"
print("\nAll offline checks passed.")
