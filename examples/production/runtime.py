"""An agent loop with production plumbing: retries, streaming, checkpoints that survive
a crash, a dollar budget, and OpenTelemetry traces. See Chapter 17.

    python test_offline.py      # crash it, resume it and trace it, offline
"""
import json
import os
from pathlib import Path

import anthropic
from opentelemetry import trace

# ---- Step 1: a client that retries ------------------------------------------
client = anthropic.Anthropic(
    max_retries=4,                                  # 429s, 5xx and dropped connections
    timeout=anthropic.Timeout(300.0, connect=10.0),  # never wait forever
)
MODEL = os.environ["AGENT_MODEL"]

# ---- Step 2: stream each step -----------------------------------------------
def stream_step(request: dict, on_text) -> anthropic.types.Message:
    """One model call, streamed: text reaches the user as it is generated."""
    with client.messages.stream(**request) as stream:
        for text in stream.text_stream:
            on_text(text)
        return stream.get_final_message()

# ---- Step 3: checkpoints ----------------------------------------------------
CHECKPOINTS = Path("checkpoints")


def save(task_id: str, state: dict) -> None:
    """Write the whole state atomically: a crash never leaves half a checkpoint."""
    CHECKPOINTS.mkdir(exist_ok=True)
    tmp = CHECKPOINTS / f"{task_id}.tmp"
    tmp.write_text(json.dumps(state))
    tmp.replace(CHECKPOINTS / f"{task_id}.json")


def load(task_id: str) -> dict | None:
    path = CHECKPOINTS / f"{task_id}.json"
    return json.loads(path.read_text()) if path.exists() else None

# ---- Step 4: cost and budget ------------------------------------------------
# Dollars per million tokens. Placeholders: copy current rates from your provider.
PRICES = {"input": 3.00, "cache_write": 3.75, "cache_read": 0.30, "output": 15.00}
MAX_STEPS, MAX_DOLLARS = 40, 5.00


class BudgetExceeded(Exception):
    pass


def cost(usage) -> float:
    tokens = {"input": usage.input_tokens, "output": usage.output_tokens,
              "cache_write": usage.cache_creation_input_tokens or 0,
              "cache_read": usage.cache_read_input_tokens or 0}
    return sum(tokens[k] * PRICES[k] for k in tokens) / 1_000_000

# ---- Step 5: the durable, traced loop ---------------------------------------
tracer = trace.get_tracer("agent")


def run(task_id: str, task: str, tools: list, run_tool, on_text=None) -> str:
    """Run a task to completion, or resume it from its last checkpoint."""
    on_text = on_text or (lambda text: print(text, end="", flush=True))
    state = load(task_id) or {"messages": [{"role": "user", "content": task}],
                              "steps": 0, "dollars": 0.0}
    messages = state["messages"]
    with tracer.start_as_current_span("invoke_agent", attributes={
            "gen_ai.operation.name": "invoke_agent", "task.id": task_id}):
        while True:
            last = messages[-1]
            if last["role"] == "user":                       # the model's turn
                if state["steps"] >= MAX_STEPS or state["dollars"] >= MAX_DOLLARS:
                    raise BudgetExceeded(f"{state['steps']} steps, ${state['dollars']:.2f}")
                response = stream_step({"model": MODEL, "max_tokens": 16000, "tools": tools,
                                        "messages": messages,
                                        "cache_control": {"type": "ephemeral"}}, on_text)
                if response.stop_reason in ("max_tokens", "refusal"):
                    raise RuntimeError(f"model stopped early: {response.stop_reason}")
                state["steps"] += 1
                state["dollars"] += cost(response.usage)
                content = [b.model_dump(mode="json", exclude_none=True) for b in response.content]
                messages.append({"role": "assistant", "content": content})  # JSON-ready
                save(task_id, state)                          # a step is never paid for twice
                continue

            calls = [b for b in last["content"] if b["type"] == "tool_use"]
            if not calls:                                     # the model has answered
                return "".join(b["text"] for b in last["content"] if b["type"] == "text")
            results = []
            for call in calls:                                # the tools' turn
                with tracer.start_as_current_span(f"execute_tool {call['name']}", attributes={
                        "gen_ai.operation.name": "execute_tool",
                        "gen_ai.tool.name": call["name"], "gen_ai.tool.call.id": call["id"]}):
                    try:  # the call ID is stable across resumes: use it as an idempotency key
                        output = run_tool(call["name"], call["input"], call["id"])
                        results.append({"type": "tool_result", "tool_use_id": call["id"],
                                        "content": output})
                    except Exception as exc:
                        results.append({"type": "tool_result", "tool_use_id": call["id"],
                                        "content": f"{type(exc).__name__}: {exc}",
                                        "is_error": True})
            messages.append({"role": "user", "content": results})
            save(task_id, state)
