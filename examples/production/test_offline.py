"""Crash the agent, resume it, run out of budget and trace it, against a local fake API.

    python test_offline.py
"""
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace as NS

# ---- A fake Messages API that streams, on 127.0.0.1 ---------------------------
requests, MODE = [], {"always_tools": False}


def sse(content: list, stop: str) -> bytes:
    usage = {"input_tokens": 1000, "cache_creation_input_tokens": 2000,
             "cache_read_input_tokens": 10000, "output_tokens": 1}
    events = [("message_start", {"type": "message_start", "message": {
        "id": f"msg_{len(requests)}", "type": "message", "role": "assistant", "model": "fake",
        "content": [], "stop_reason": None, "stop_sequence": None, "usage": usage}})]
    for i, block in enumerate(content):
        if block["type"] == "text":
            events.append(("content_block_start", {"type": "content_block_start", "index": i,
                                                   "content_block": {"type": "text", "text": ""}}))
            for piece in block["pieces"]:
                events.append(("content_block_delta", {"type": "content_block_delta", "index": i,
                               "delta": {"type": "text_delta", "text": piece}}))
        else:
            events.append(("content_block_start", {"type": "content_block_start", "index": i,
                           "content_block": {**block, "input": {}}}))
            events.append(("content_block_delta", {"type": "content_block_delta", "index": i,
                           "delta": {"type": "input_json_delta",
                                     "partial_json": json.dumps(block["input"])}}))
        events.append(("content_block_stop", {"type": "content_block_stop", "index": i}))
    events += [("message_delta", {"type": "message_delta", "usage": {"output_tokens": 500},
                                  "delta": {"stop_reason": stop, "stop_sequence": None}}),
               ("message_stop", {"type": "message_stop"})]
    return "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in events).encode()


class FakeAPI(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        requests.append(body)
        last = body["messages"][-1]["content"]
        answered = isinstance(last, list) and last[0].get("type") == "tool_result"
        if answered and not MODE["always_tools"]:
            data = sse([{"type": "text", "pieces": ["It is ", "noon."]}], "end_turn")
        else:
            call = {"type": "tool_use", "id": f"toolu_{len(requests)}", "name": "get_time",
                    "input": {"city": "Paris"}}
            data = sse([call], "tool_use")
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


server = ThreadingHTTPServer(("127.0.0.1", 0), FakeAPI)
threading.Thread(target=server.serve_forever, daemon=True).start()
for name in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"):
    os.environ.pop(name, None)
os.environ.update(ANTHROPIC_BASE_URL=f"http://127.0.0.1:{server.server_port}",
                  ANTHROPIC_API_KEY="not-used", AGENT_MODEL="fake-model", NO_PROXY="127.0.0.1")

# ---- Optional: capture spans in memory ----------------------------------------
try:
    from opentelemetry import trace
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
    spans = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(spans))
    trace.set_tracer_provider(provider)  # before the client is created
except ImportError:
    spans = None

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.chdir(tempfile.mkdtemp())                     # checkpoints/ is written here
import runtime  # noqa: E402

TOOLS = [{"name": "get_time", "description": "Current time in a city.",
          "input_schema": {"type": "object", "properties": {"city": {"type": "string"}},
                           "required": ["city"]}}]


class Crash(BaseException):
    """Stands in for the process dying: not caught by the loop's error handling."""


# 1. A normal run: streamed text, a checkpoint, and the cost of two steps.
seen, calls = [], []
answer = runtime.run("t1", "What time is it in Paris?", TOOLS,
                     lambda name, args, call_id: calls.append(call_id) or "12:00",
                     on_text=seen.append)
assert answer == "It is noon." and seen == ["It is ", "noon."], (answer, seen)
state = json.loads(Path("checkpoints/t1.json").read_text())
assert state["steps"] == 2 and len(state["messages"]) == 4
per_step = (1000 * 3.00 + 2000 * 3.75 + 10000 * 0.30 + 500 * 15.00) / 1_000_000
assert abs(state["dollars"] - 2 * per_step) < 1e-9
assert requests[0]["stream"] is True and requests[0]["cache_control"] == {"type": "ephemeral"}
assert requests[1]["messages"][1]["content"][0] == {
    "type": "tool_use", "id": "toolu_1", "name": "get_time", "input": {"city": "Paris"}}
print("run, stream and checkpoint: ok")

# 2. Crash during a tool call, then resume: the paid-for step is not repeated.
requests.clear()


def crash_once(name, args, call_id):
    calls.append(call_id)
    if len(calls) == 2:
        raise Crash()
    return "12:00"


try:
    runtime.run("t2", "What time is it in Paris?", TOOLS, crash_once, on_text=lambda t: None)
    raise AssertionError("expected a crash")
except Crash:
    pass
assert len(requests) == 1
assert json.loads(Path("checkpoints/t2.json").read_text())["messages"][-1]["role"] == "assistant"
answer = runtime.run("t2", "ignored on resume", TOOLS, crash_once, on_text=lambda t: None)
assert answer == "It is noon." and len(requests) == 2, len(requests)
assert calls[1] == calls[2] == "toolu_1"  # same call ID before and after the crash
print("crash and resume: ok")

# 3. Tool errors go back to the model; the budget stops a runaway loop.
requests.clear()
MODE["always_tools"] = True
runtime.MAX_STEPS = 3


def broken(name, args, call_id):
    raise TimeoutError("upstream timed out")


try:
    runtime.run("t3", "Loop forever", TOOLS, broken, on_text=lambda t: None)
    raise AssertionError("expected the budget to stop it")
except runtime.BudgetExceeded as exc:
    assert "3 steps" in str(exc)
assert len(requests) == 3
assert requests[1]["messages"][-1]["content"][0]["is_error"] is True
print("tool errors and budget: ok")

# 4. Cost counts every kind of token.
usage = NS(input_tokens=10, output_tokens=10, cache_creation_input_tokens=None,
           cache_read_input_tokens=None)
assert abs(runtime.cost(usage) - (10 * 3.00 + 10 * 15.00) / 1_000_000) < 1e-12
print("cost: ok")

# 5. Traces: our agent and tool spans, with the SDK's own span for each model call.
if spans is None:
    print("traces: skipped (pip install opentelemetry-sdk to test them)")
else:
    names = [s.name for s in spans.get_finished_spans()]
    assert {"invoke_agent", "execute_tool get_time", "anthropic.messages.create"} <= set(names)
    finished = spans.get_finished_spans()
    agents = {s.context.span_id for s in finished if s.name == "invoke_agent"}
    for span in finished:
        if span.name != "invoke_agent":  # every model and tool span nests in an agent run
            assert span.parent is not None and span.parent.span_id in agents, span.name
    sdk_span = next(s for s in finished if s.name == "anthropic.messages.create")
    assert sdk_span.attributes["gen_ai.usage.output_tokens"] == 500
    print("traces: ok")
print("all tests passed")
