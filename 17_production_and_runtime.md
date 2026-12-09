[← Back to Table of Contents](./README.md)

# Chapter 17 — Production & Runtime

A demo agent runs once, for a few minutes, while you watch. A production agent runs thousands of times, sometimes for hours, while nobody watches. Along the way it meets crashes, deploys, rate limits, flaky tools and a monthly bill. The model is the same in both cases. What differs is the **runtime** around it: how the agent is served, how it survives failure, how long-running work carries on across sessions, and how you see and pay for what it does.

This chapter builds that runtime piece by piece, in about 100 lines of Python: retries, streaming, checkpoints that survive a crash, a dollar budget and traces. The code is in [`examples/production/`](https://github.com/divine-benevolence/agents/tree/main/examples/production). Its offline test crashes the agent halfway through a task and checks that it resumes without paying for the same step twice.

## The runtime stack

<div class="diagram">
<div class="diagram-title">What surrounds the agent loop in production</div>
<div class="layer-stack">
  <div class="layer accent">🖥️ Interface <small>chat UI, API, background jobs, schedules, webhooks</small></div>
  <div class="layer blue">🤖 Harness <small>the loop, context management, tools, permissions</small></div>
  <div class="layer purple">💾 State and durability <small>checkpoints, queues, durable execution, resumable sessions</small></div>
  <div class="layer orange">📦 Sandbox <small>containers or microVMs for code and files; network egress rules</small></div>
  <div class="layer green">🚦 Model gateway <small>retries, timeouts, rate limits, fallbacks, routing, caching</small></div>
  <div class="layer pink">🔭 Observability and cost <small>traces, metrics, budgets, online evaluation</small></div>
</div>
</div>

| Layer | The question it answers | Where it's covered |
|---|---|---|
| Interface | How do people and systems start runs and see results? | [How agents are served](#how-agents-are-served) |
| Harness | What does the agent do at each step? | [Chapters 4](./04_the_agent_loop.md), [5](./05_context_engineering.md) and [14](./14_build_your_first_agent.md) |
| State and durability | What happens when the process dies? | [Steps 3 and 5](#step-3-checkpoints) |
| Sandbox | What can the agent's code and tools touch? | [Sandboxes and permissions](#sandboxes-and-permissions), [Chapter 19](./19_safety_and_security.md) |
| Model gateway | What happens when the API is slow, busy or down? | [Step 1](#step-1-a-client-that-retries) |
| Observability and cost | What did it do, and what did it cost? | [Steps 4 and 5](#step-4-cost-and-budget), [Observability](#observability) |

## How agents are served

| Shape | Who is waiting | Transport | Typical use |
|---|---|---|---|
| Request and response | A program, for seconds | HTTP | Classify, extract, a short tool-using answer |
| Streaming chat | A person, watching | Server-sent events or WebSockets | Assistants and copilots |
| Background job | Nobody, for minutes or hours | A queue and workers; a notification when done | Coding agents that open pull requests; research reports |
| Event-driven | Nobody | A webhook into a queue | Triage every new issue or alert |
| Scheduled | Nobody | A scheduler | Daily digests, monitors, clean-ups |

**Streaming** matters whenever a person is waiting. The number they feel is **time to first token** (TTFT), not the total time. Stream the model's text as it arrives, show tool activity ("Searching the docs…"), and let people interrupt. Protocols such as AG-UI ([Chapter 12](./12_agent_interoperability.md)) carry these events to a front end in a standard shape.

**Background agents** have become a standard product shape. GitHub Copilot's coding agent, OpenAI's Codex and Claude Code on the web take a task, work in a cloud sandbox and report back with a pull request. Nobody is watching them, so the rest of this chapter matters even more for them: they have to resume after failures, stay inside a budget, know when they are done and leave work that a person can review.

## Step 1: A client that retries

```python
"""An agent loop with production plumbing: retries, streaming, checkpoints that survive
a crash, a dollar budget, and OpenTelemetry traces. See Chapter 17.

    python test_offline.py      # crash it, resume it and trace it, offline
"""
import json
import os
from pathlib import Path

import anthropic
from opentelemetry import trace

client = anthropic.Anthropic(
    max_retries=4,                                  # 429s, 5xx and dropped connections
    timeout=anthropic.Timeout(300.0, connect=10.0),  # never wait forever
)
MODEL = os.environ["AGENT_MODEL"]
```

Model APIs fail in ordinary ways: rate limits (HTTP 429), overloaded or failing servers (5xx), dropped connections and slow responses. The Anthropic SDK already retries connection errors, 408, 409, 429 and 5xx responses with exponential backoff, twice by default. Raise `max_retries` for background work, where waiting a minute is better than failing a task. Always set a **timeout** you chose. The default is 10 minutes, too long for someone watching and possibly too short for a very long output.

Retries handle blips. Sustained trouble needs more:

- **Rate limits** cap requests and tokens per minute. Parallel agents hit them fast. Cap concurrency with a semaphore or a worker pool, queue the rest, and spread background work out over time.
- **Fallbacks** switch to another model or provider when the primary is down. Fall back **per task, not mid-conversation**, where you can: prompt caches belong to one model, so switching starts from a cold cache, and a different model behaves differently halfway through a plan. Run your evals on the fallback model too.
- **Routing** sends easy tasks to cheaper models ([Chapter 16](./16_agentic_design_patterns.md)).

## Step 2: Stream every step

```python
def stream_step(request: dict, on_text) -> anthropic.types.Message:
    """One model call, streamed: text reaches the user as it is generated."""
    with client.messages.stream(**request) as stream:
        for text in stream.text_stream:
            on_text(text)
        return stream.get_final_message()
```

`text_stream` yields text as the model writes it, and `get_final_message()` returns the complete message, with tool calls and usage, once the stream ends. Streaming also avoids HTTP timeouts on long outputs. The loop is unchanged: it still gets a whole message per step.

## Step 3: Checkpoints

```python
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
```

A checkpoint is the agent's whole state, saved after every step: the message history plus the counters. Writing to a temporary file and renaming it is atomic on the same file system, so a crash in the middle of a write leaves the previous checkpoint intact. In production the same two functions write to a database row or an object store instead of a local file.

## Step 4: Cost and budget

```python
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
```

The `usage` on every response splits input into new tokens, tokens written to the cache and tokens read from it, each with its own price. Output tokens usually cost several times as much as input. `cost()` prices all four. The rates here are placeholders; copy current ones from your provider's pricing page.

The number that matters is **cost per successful task**. That is everything spent, including retries, subagents and failed runs, divided by the tasks that actually succeeded. An agent that is cheap per call but succeeds half the time is expensive.

| Lever | What it saves | The trade-off |
|---|---|---|
| Prompt caching | Re-read input costs a tenth of the normal price or less | Keep the prefix stable ([Chapter 5](./05_context_engineering.md)) |
| Model routing | Easy work runs on cheaper models | Misroutes; evaluate the router |
| Batch API | 50% on Anthropic's Message Batches API | Results within 24 hours (most within an hour); only for work nobody is waiting for |
| Effort and thinking settings | Fewer reasoning tokens on easy steps | Quality on hard steps |
| Smaller tool results | Input tokens on every later step | The agent may need to fetch details again |
| Compaction and clearing old tool results | Input tokens in long sessions | Lossy; keep notes outside the context ([Chapter 7](./07_memory_systems.md)) |
| Budgets and step limits | Bounds the worst case | Stops a few legitimate long runs, which you then review |

## Step 5: The durable, traced loop

```python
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
```

The loop is a small state machine driven by the last message in the history:

- **The last message is from the user** (a task, or tool results): it is the model's turn. Check the budget, call the model, append its reply, save.
- **The last message is the model's, with tool calls**: it is the tools' turn. Run them, append the results, save.
- **The last message is the model's, without tool calls**: the task is done.

Because the state is saved after every turn, `run()` with the same task ID **resumes** wherever the last run stopped. Kill the process in the middle of a tool call, start it again, and the loop finds the model's tool request at the end of the history and runs the tools. It does not call the model for that step again: a step is never paid for twice.

There is one gap no checkpoint can close. If the process dies *after* a tool has acted but *before* the checkpoint records the result, the tool runs again on resume. That is why each tool receives the tool call's ID, which stays the same across resumes. A tool with side effects uses it as an **idempotency key**, for example the `Idempotency-Key` header of a payment API, so that a repeated call has no extra effect.

**Durable execution** generalises this idea. Workflow engines such as Temporal, Restate, DBOS and Inngest record the result of every step and replay a crashed workflow up to where it stopped. Agent frameworks offer the same in smaller form: LangGraph's checkpointers (which power the durable approval in [Chapter 16](./16_agentic_design_patterns.md)), and session resume in the Claude Agent SDK (`resume=` with a session ID). Whatever the mechanism, the rules are the same: persist after every step, make side effects idempotent, and keep the state small enough to save often.

## Observability

You cannot improve, debug or trust what you cannot see. An agent needs a **trace** for every run: a tree of spans with timing, tokens and outcome for every model call, tool call and subagent.

<div class="diagram">
<div class="diagram-title">One run, as a trace</div>
<div class="flow">
  <div class="flow-node accent wide">🤖 invoke_agent <small>task ID, total steps, cost, outcome</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-h">
    <div class="flow-node blue">🧠 anthropic.messages.create <small>model, tokens in and out, cache reads, latency</small></div>
    <div class="flow-node orange">🔧 execute_tool get_time <small>arguments, duration, error</small></div>
    <div class="flow-node blue">🧠 anthropic.messages.create</div>
  </div>
</div>
</div>

**OpenTelemetry** is the standard. Its **GenAI semantic conventions** name the attributes, such as `gen_ai.operation.name`, `gen_ai.tool.name` and `gen_ai.usage.input_tokens`, so traces from any framework work in any backend. In `run()`, the agent and tool spans are ours. The model-call spans come from the Anthropic SDK itself: once your application registers an OpenTelemetry tracer provider, the SDK emits a span for every API call, with token usage, nested under whatever span is current. (SDK tracing is in beta at the time of writing.) By default these spans carry metadata only. Prompts and responses are included only if you opt in, which matters for privacy.

`demo.py` turns tracing on and runs one task. Swap the console exporter for an OTLP exporter to send the spans to a real backend:

```python
"""Run one traced task. The answer streams; the spans print when the run ends.

    pip install anthropic opentelemetry-sdk
    python demo.py "What time is it in Tokyo?"
"""
import sys
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter

provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(ConsoleSpanExporter()))  # or an OTLP exporter
trace.set_tracer_provider(provider)  # before the first model call

import runtime  # noqa: E402

TOOLS = [{
    "name": "get_time",
    "description": "The current local time for an IANA time zone, such as Asia/Tokyo.",
    "input_schema": {"type": "object", "additionalProperties": False, "required": ["timezone"],
                     "properties": {"timezone": {"type": "string"}}},
}]


def run_tool(name: str, args: dict, call_id: str) -> str:
    return datetime.now(ZoneInfo(args["timezone"])).strftime("%H:%M on %A")


if __name__ == "__main__":
    runtime.run(f"demo-{uuid.uuid4().hex[:8]}", sys.argv[1], TOOLS, run_tool)
    print()
    provider.shutdown()  # flush the remaining spans
```

Most agent frameworks trace too, and the backends that understand these conventions include Langfuse, LangSmith, Arize Phoenix, Braintrust, Datadog and Honeycomb.

What to watch, across all runs:

| Signal | Why it matters |
|---|---|
| Task success rate | Is it working? Measured by online graders, user feedback and sampled reviews ([Chapter 18](./18_evaluation.md)) |
| Cost per successful task | The real price of the product |
| Steps and tokens per task, at p50 and p95 | Rising numbers mean confusion, loops or bloated tool results |
| Time to first token; end-to-end time at p95 | What users feel |
| Cache hit rate | Falling means something in the prefix changed |
| Errors by tool | Which tool or upstream service is failing |
| Stop reasons | Spikes in `max_tokens`, refusals, budget stops or step limits |
| Approvals refused and escalations | Where the agent's judgement and people's disagree |

Alert on what signals a runaway: a task over budget, the same tool called with the same arguments again and again, a sudden rise in errors or cost. Keep transcripts, with privacy controls, because the failures they record are your best source of new eval cases.

## Long-running agents

Some tasks outlast a context window, and some outlast a session: building an app, a large migration, a long research project. Compaction ([Chapter 5](./05_context_engineering.md)) and memory ([Chapter 7](./07_memory_systems.md)) stretch one session. Work across many sessions needs a **harness** that keeps the state of the work outside the model.

Anthropic's *Effective harnesses for long-running agents* (November 2025) describes one that works for coding. The first session runs an **initializer** prompt that sets up the project, and every later session runs a **coding** prompt that makes incremental progress. Both use the same tools and harness. The initializer writes:

- a **feature list** as JSON, with every feature marked as failing. JSON was chosen because the model is less likely to rewrite it than Markdown, and later sessions may change only the pass/fail field;
- an **`init.sh`** script that starts the app, so no session wastes time working out how to run it;
- a **progress file** that each session appends to;
- a first **git commit**.

A feature list entry looks like this:

```json
{
  "category": "functional",
  "description": "A user can rename a saved chat",
  "steps": ["Open a saved chat", "Click rename", "Type a new name and press Enter",
            "Check that the sidebar shows the new name"],
  "passes": false
}
```

Then every session follows the same routine:

<div class="diagram">
<div class="diagram-title">One session of a long-running coding agent</div>
<div class="cycle">
  <div class="cycle-step blue">🧭 Get your bearings: read the progress file and git log, start the app, check it still works</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">🎯 Pick the most important failing feature, just one</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step orange">🛠️ Build it and test it end to end, as a user would</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">💾 Mark it passing, commit, log progress, leave a clean state</div>
</div>
</div>

Each piece answers a failure seen without it:

| Failure without the harness | The fix |
|---|---|
| Trying to build everything at once and running out of context midway | One feature per session |
| Declaring the job done when only some features exist | A complete feature list, with every feature failing until proven otherwise |
| Leaving broken or undocumented work for the next session | Commit and update the progress file before the session ends |
| Marking features done after unit tests or a `curl` call, without trying them | End-to-end tests through browser automation, "as a human user would" |
| Spending each session working out how to run the app | `init.sh` |

The post is candid about the limits. Compaction alone was not enough. The browser tools could not see some things, such as browser-native alert dialogs. Whether one general agent or a team of specialists works better is still an open question. The pattern itself generalises beyond coding: keep the state of the work in files, make each session small and verifiable, and leave things clean for the next one.

A cruder relative is the **Ralph loop**, which Geoffrey Huntley described in 2025: run a coding agent on the same prompt file in a shell loop, over and over. Each pass starts with a fresh context, reads the spec and the plan, does the next piece of work and exits. It spends tokens freely and works only when the tests and the spec are strong enough for the agent to check itself against, but it shows how far files plus fresh contexts can go.

## Sandboxes and permissions

An agent that runs code or edits files needs a boundary that holds even when the model is wrong or has been manipulated ([Chapter 19](./19_safety_and_security.md)).

| Isolation | How strong | Typical use |
|---|---|---|
| OS-level sandbox for one process | Restricts files and network for a local agent | Coding agents on a developer's machine |
| Container | Separate file system and process tree; shares the host kernel | Trusted code, team-internal agents |
| gVisor, or a microVM such as Firecracker | Its own kernel boundary | Untrusted code; multi-tenant services |
| Hosted sandbox services | MicroVMs or containers per session, managed for you | Code execution in products (E2B, Daytona, Modal and others) |

Two rules matter more than the isolation technology:

- **Control egress.** Allow outbound network traffic only to the hosts the task needs. Without a way to send data out, a prompt injection cannot exfiltrate anything.
- **Keep secrets out of the sandbox.** Have a proxy outside the sandbox add API keys to requests, so the agent can use a credential without ever being able to read or leak it.

On top of isolation sit **permission modes**, the harness settings for how much an agent may do without asking. The Claude Agent SDK's modes include `default` (ask), `acceptEdits` (file edits allowed, other actions ask), `plan` (read and plan, change nothing) and `bypassPermissions` (ask nothing, which is safe only inside a sandbox you trust). It also has a `max_budget_usd` option that caps the spend of a run. Combine a mode with allow and deny rules for specific tools and commands ([Chapter 6](./06_tools_mcp_and_skills.md)).

## Deploying

You can **host the runtime yourself**: an API in front, a queue, workers that run the loop, a database for checkpoints, a pool of sandboxes and an OpenTelemetry pipeline. Or you can use a **managed agent runtime**, which provides the loop, sandboxes, state and scaling as a service. Examples include Amazon Bedrock AgentCore, Google's Vertex AI Agent Engine, Microsoft Foundry Agent Service and Claude Managed Agents. Managed runtimes remove operational work in exchange for less control and a tighter tie to one vendor ([Chapter 13](./13_agentic_frameworks.md)).

Either way, treat an agent release like any other software release, with a few additions:

- **Version the whole agent together**: prompts, tool definitions, model IDs and settings. A one-word prompt change is a release.
- **Pin model versions**, and upgrade deliberately, with evals, rather than when an alias moves.
- **Gate releases on evals** in CI ([Chapter 18](./18_evaluation.md)), and watch the online signals above after each rollout.
- **Roll out gradually**: shadow traffic first (run the new version and compare, without showing its output), then a canary percentage.
- **Keep a kill switch**: a flag that stops an agent, or disables one tool, without a deploy.

## A production checklist

| Area | Ready when… |
|---|---|
| Limits | Steps, tokens, dollars and wall-clock time are capped in code, per task and per user |
| Failure | Timeouts and retries are set; rate limits are handled with concurrency caps; a fallback exists for critical paths |
| State | Every step is checkpointed; a crashed task resumes; tools with side effects are idempotent |
| Safety | Tools run in a sandbox with egress control; secrets stay outside; risky actions need approval |
| Visibility | Every run has a trace; cost, success, latency and stop reasons are on a dashboard; alerts are set |
| Quality | An eval suite gates releases; failures from production become new cases |
| Release | Prompts, tools and model versions are versioned together; rollouts are gradual; there is a kill switch |

## Key takeaways

- The model is the same in a demo and in production. The **runtime** is what differs: serving, durability, sandboxes, the model gateway and observability.
- Let the SDK **retry** transient errors, set your own **timeouts**, cap concurrency for rate limits, and fall back per task.
- **Stream** whenever a person is waiting; time to first token is what they feel.
- **Checkpoint after every step** and resume from the last message. Use the tool call ID as an **idempotency key**, so side effects happen once.
- Measure **cost per successful task**, and enforce budgets in code.
- **Trace every run** with OpenTelemetry. The Anthropic SDK can emit model-call spans itself; add agent and tool spans around them.
- **Long-running agents** keep the state of the work in files: a feature list, a progress log, git history. They do one verified increment per session.
- Ship agents like software: versioned together, gated by evals, rolled out gradually, with a kill switch.

## What's Next

Every section of this chapter ended in the same place: you need to know whether the agent is actually working. Next: how to evaluate agents, from code-graded checks to LLM judges, benchmarks and pass^k.

**Next: [Chapter 18 — Evaluating Agents →](./18_evaluation.md)**

---

[← Previous: Chapter 16 — Agentic Design Patterns](./16_agentic_design_patterns.md) · [Next: Chapter 18 — Evaluating Agents →](./18_evaluation.md)

*Last updated: December 2026*
