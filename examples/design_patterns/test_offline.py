"""Run every pattern against a fake model that answers by rule: no API key, no cost.

    python test_offline.py
"""
import json
import os
import sys
import threading
from pathlib import Path
from types import SimpleNamespace as NS

os.environ.setdefault("AGENT_MODEL", "big-model")
os.environ.setdefault("FAST_MODEL", "small-model")
os.environ.setdefault("ANTHROPIC_API_KEY", "not-used")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import patterns  # noqa: E402


class FakeModel:
    """Answers each request with rule(request); records requests. Thread-safe."""
    def __init__(self, rule):
        self.rule, self.requests, self.lock = rule, [], threading.Lock()
        self.messages = self

    def create(self, **request):
        with self.lock:
            self.requests.append(request)
        reply = self.rule(request)
        stop = "end_turn"
        if isinstance(reply, tuple):
            reply, stop = reply
        if not isinstance(reply, str):
            reply = json.dumps(reply)
        return NS(content=[NS(type="text", text=reply)], stop_reason=stop)


def use(rule):
    patterns.client = fake = FakeModel(rule)
    return fake


def prompt(request):
    return request["messages"][0]["content"]


# The building block: structured output is requested and parsed; early stops raise.
fake = use(lambda r: {"ok": True})
assert patterns.ask("x", schema=patterns.schema(ok="bool")) == {"ok": True}
fmt = fake.requests[0]["output_config"]["format"]
assert fmt["type"] == "json_schema" and fmt["schema"]["additionalProperties"] is False
assert "system" not in fake.requests[0]
use(lambda r: ("partial", "max_tokens"))
try:
    patterns.ask("x")
    raise AssertionError("expected an error")
except RuntimeError as e:
    assert "max_tokens" in str(e)
enum = patterns.schema(route=["a", "b"])["properties"]["route"]
assert enum == {"type": "string", "enum": ["a", "b"]}
print("ask and schema: ok")

# Prompt chaining: the gate stops a chain whose outline lost a ticket.
CHANGES = "AB-1 Faster search\nAB-2 Dark mode\nAB-3 Fix crash on login"
use(lambda r: "- Speed: faster search (AB-1)\n- Looks: dark mode (AB-2)"
    if "outline" in prompt(r) and "Group" in prompt(r) else "notes")
try:
    patterns.release_notes(CHANGES)
    raise AssertionError("expected the gate to fail")
except ValueError as e:
    assert "AB-3" in str(e)
fake = use(lambda r: "- AB-1, AB-2, AB-3" if "Group" in prompt(r) else "Release notes!")
assert patterns.release_notes(CHANGES) == "Release notes!" and len(fake.requests) == 2
print("prompt chain and gate: ok")

# Routing: the classifier picks both the system prompt and the model.
fake = use(lambda r: {"route": "billing", "hard": True} if "Classify" in prompt(r) else "reply")
assert patterns.support_reply("I was charged twice") == "reply"
classify, answer = fake.requests
assert classify["model"] == "small-model" and classify["output_config"]["format"]["schema"][
    "properties"]["route"]["enum"] == ["billing", "technical", "other"]
assert answer["model"] == "big-model" and answer["system"] == patterns.ROUTES["billing"]
fake = use(lambda r: {"route": "other", "hard": False} if "Classify" in prompt(r) else "hi")
patterns.support_reply("hello")
assert fake.requests[1]["model"] == "small-model"
print("routing: ok")

# Sectioning and voting.
use(lambda r: f"notes on {prompt(r).split(' for ')[1].split(' only')[0]}")
assert patterns.review("x = 1") == {a: f"notes on {a}" for a in patterns.ASPECTS}
count = iter(range(100))
lock = threading.Lock()


def two_of_five(request):
    with lock:
        return {"vulnerable": next(count) < 2}


use(two_of_five)
assert patterns.looks_vulnerable("q = f'SELECT {x}'") is True
count = iter(range(100))
use(lambda r: {"vulnerable": False})
assert patterns.looks_vulnerable("x = 1") is False
print("sectioning and voting: ok")

# Orchestrator-workers: code caps the plan, workers run, the lead synthesises.
plan = {"subtasks": [f"brief {i}" for i in range(7)]}
fake = use(lambda r: plan if "Split" in prompt(r) else
           ("final" if "findings" in prompt(r) else f"result of {prompt(r)}"))
assert patterns.orchestrate("Compare three databases") == "final"
workers = [prompt(r) for r in fake.requests if prompt(r).startswith("brief")]
assert sorted(workers) == [f"brief {i}" for i in range(5)]
assert "result of brief 4" in prompt(fake.requests[-1])
print("orchestrator-workers: ok")

# Evaluator-optimizer: revise until the reviewer passes it, or report failure.
grades = iter([{"passes": False, "feedback": "shorter"}, {"passes": True, "feedback": ""}])
fake = use(lambda r: next(grades) if r.get("system") == "You are a strict reviewer."
           else ("draft 2" if "shorter" in prompt(r) else "draft 1"))
assert patterns.refine("Write a tagline", "Under 8 words") == ("draft 2", True)
fake = use(lambda r: {"passes": False, "feedback": "no"}
           if r.get("system") == "You are a strict reviewer." else "draft")
assert patterns.refine("Write a tagline", "Under 8 words", max_revisions=2) == ("draft", False)
assert len(fake.requests) == 1 + 2 * 2 + 1  # draft, 2 x (grade + revise), final grade
print("evaluator-optimizer: ok")

# Guardrail: the check vetoes the main reply.
use(lambda r: {"allowed": False} if "output_config" in r else "Here is how to pick a lock")
assert patterns.guarded_reply("How do I pick a lock?") == "Sorry, I can only help with cooking."
use(lambda r: {"allowed": True} if "output_config" in r else "Sear it first.")
assert patterns.guarded_reply("How do I cook a steak?") == "Sear it first."
print("guardrail: ok")

# Human in the loop: the graph pauses, and a later call resumes it.
try:
    from approval_graph import Command, graph
except ImportError:
    print("approval graph: skipped (pip install langgraph to test it)")
else:
    run = {"configurable": {"thread_id": "test"}}
    paused = graph.invoke({"order_id": "B7", "amount": 5.0, "status": "pending"}, run)
    assert paused["__interrupt__"][0].value == "Refund $5.00 on order B7?"
    assert graph.invoke(Command(resume="no"), run)["status"] == "rejected"
    print("approval graph: ok")
print("all tests passed")
