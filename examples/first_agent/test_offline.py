"""Test the agent's control flow with a scripted fake model: no API key, no cost.

    python test_offline.py
"""
import asyncio
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace as NS

HERE = Path(__file__).resolve().parent
os.chdir(tempfile.mkdtemp())                       # notes/ is written here
os.environ.setdefault("AGENT_MODEL", "fake-model")
os.environ.setdefault("ANTHROPIC_API_KEY", "not-used")
sys.path.insert(0, str(HERE))
import agent  # noqa: E402
import eval as evaluation  # noqa: E402

docs = Path(tempfile.mkdtemp())
(docs / "loop.md").write_text("# The loop\n\nAn agent calls tools in a loop.\nIt stops when done.\n")
(docs / "secret.txt").write_text("not a document")
agent.DOCS = docs.resolve()


def reply(*content, stop="end_turn"):
    return NS(content=list(content), stop_reason=stop,
              usage=NS(input_tokens=100, cache_creation_input_tokens=None,
                       cache_read_input_tokens=400, output_tokens=20))


def text(t):
    return NS(type="text", text=t)


def call(name, **args):
    return NS(type="tool_use", id=f"id_{name}_{len(args)}", name=name, input=args)


class FakeModel:
    """Replays scripted replies and records every request."""
    def __init__(self, *replies):
        self.replies, self.requests = list(replies), []
        self.messages = self

    def create(self, **request):
        self.requests.append(request)
        return self.replies.pop(0)


def run(*replies, approve=lambda *a: True):
    agent.client = fake = FakeModel(*replies)
    messages = [{"role": "user", "content": "How does the loop end?"}]
    answer, usage = agent.run_turn(messages, approve=approve, log=lambda *a: None, max_steps=4)
    return answer, usage, messages, fake


# 1. Search, read, answer with a valid citation.
answer, usage, messages, fake = run(
    reply(call("search_docs", query="stops"), stop="tool_use"),
    reply(call("read_doc", path="loop.md", start=1, end=50), stop="tool_use"),
    reply(text("It stops when the task is done [loop.md:4].")))
results = [m["content"] for m in messages if m["role"] == "user"][1:]
assert "loop.md:4: It stops when done." in results[0][0]["content"]
assert "    4  It stops when done." in results[1][0]["content"]
assert agent.check_citations(answer) == [] and usage["steps"] == 3
assert usage["input_tokens"] == 1500 and usage["cached_tokens"] == 1200
assert fake.requests[0]["tools"] == agent.TOOLS and fake.requests[0]["system"] == agent.SYSTEM
print("search → read → cited answer: ok")

# 2. Sandbox: traversal and non-markdown files come back as tool errors.
answer, _, messages, _ = run(
    reply(call("read_doc", path="../secret.txt", start=1, end=5),
          call("read_doc", path="secret.txt", start=1, end=5), stop="tool_use"),
    reply(text("I couldn't find it.")))
errors = messages[2]["content"]
assert all(r["is_error"] and "search_docs" in r["content"] for r in errors), errors
print("path sandbox: ok")

# 3. A declined approval is reported to the model, and nothing is written.
_, _, messages, _ = run(
    reply(call("save_note", title="Loop notes", text="..."), stop="tool_use"),
    reply(text("Okay, I won't save it.")), approve=lambda *a: False)
assert messages[2]["content"][0]["is_error"] and not Path("notes").exists()
_, _, messages, _ = run(
    reply(call("save_note", title="Loop: notes!", text="body"), stop="tool_use"),
    reply(text("Saved.")))
assert Path("notes/loop-notes.md").read_text().startswith("# Loop: notes!")
print("approval gate: ok")

# 4. Invented citations are caught.
assert agent.check_citations("See [loop.md:99] and [nowhere.md:1].") == [
    "loop.md has no line 99", "nowhere.md does not exist"]
assert agent.check_citations("No sources at all.") == ["the answer cites no sources"]
print("citation check: ok")

# 5. The step limit stops a runaway loop; other stop reasons are handled.
answer, usage, _, _ = run(*[reply(call("search_docs", query="x"), stop="tool_use")] * 4)
assert answer.startswith("Stopped after 4 steps") and usage["steps"] == 4
answer, *_ = run(reply(text("Partial"), stop="max_tokens"))
assert "cut off" in answer
answer, *_ = run(reply(text(""), stop="refusal"))
assert "declined" in answer
print("step limit and stop reasons: ok")

# 6. The eval grader.
pass_case = evaluation.CASES[2]
assert evaluation.grade(pass_case, "Local servers use stdio [loop.md:3].") == [
    "should cite one of ['06_tools_mcp_and_skills.md']"]
assert evaluation.grade(evaluation.CASES[-1], "The documents don't cover that.") == []
assert evaluation.grade(evaluation.CASES[-1], "It is about qubits.") != []
print("eval grader: ok")

# 7. The SDK version's hook keeps the built-in tools inside DOCS.
try:
    import sdk_agent
except ImportError:
    print("SDK hook: skipped (pip install claude-agent-sdk to test it)")
else:
    def decide(tool, **tool_input):
        hook_input = {"tool_name": tool, "tool_input": tool_input}
        result = asyncio.run(sdk_agent.stay_in_docs(hook_input, None, None))
        return result.get("hookSpecificOutput", {}).get("permissionDecision", "no objection")
    assert decide("Read", file_path=str(docs / "loop.md")) == "no objection"
    assert decide("Grep", pattern="/api/") == "no objection"   # a regex, not a path
    assert decide("Glob", pattern="**/*.md") == "no objection"
    assert decide("Read", file_path="/etc/passwd") == "deny"
    assert decide("Grep", pattern="x", path="../") == "deny"
    assert decide("Glob", pattern="/etc/*") == "deny"
    assert decide("Glob", pattern="../*.md") == "deny"
    print("SDK hook: ok")
print("all tests passed")
