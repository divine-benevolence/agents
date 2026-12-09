[← Back to Table of Contents](./README.md)

# Chapter 4 — The Agent Loop

## The heartbeat

Every agent is driven by a **loop**: a repeated cycle of observing, thinking and acting. As long as the loop runs, the agent is working; when it stops, the agent has finished, given up or hit a limit.

<div class="diagram">
<div class="diagram-title">The agent loop</div>
<div class="cycle">
  <div class="cycle-step accent">👀 Observe</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">🤔 Think</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">⚡ Act</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step blue">🔄 Repeat or stop</div>
</div>
</div>

| Phase | What happens | Who does it |
|-------|-------------|---------|
| **Observe** | New information enters the context: the user's message, a tool result, an error | The harness appends it |
| **Think** | The model reads the whole context and decides what to do next | The model, in one call |
| **Act** | The model emits tool calls, or a final answer | The model decides; the harness executes |
| **Repeat** | Tool results become the next observation | The harness, until a stop condition |

One pass through the loop is a **step** (or *turn*): a model call plus the tool calls it requests. The complete record of a run (every model output, tool call and result, in order) is its **trajectory**. Trajectories are what you debug, what you evaluate ([Chapter 18](./18_evaluation.md)) and, in training, what models learn from ([Chapter 20](./20_training_agentic_models.md)).

## ReAct: reasoning and acting, interleaved

The most influential description of the loop is **ReAct** (Reason + Act, 2022). The model alternates a thought, an action and an observation:

```text
User: What's the population of the city that hosted the 2024 Summer Olympics?

Thought: First I need the host city.
Action: web_search("2024 Summer Olympics host city")
Observation: The 2024 Summer Olympics were held in Paris, France.

Thought: Now the population of Paris. City proper and metro area differ, so I'll give both.
Action: web_search("Paris population city proper metropolitan area")
Observation: City proper: about 2.1 million. Metropolitan area: about 13 million.

Answer: Paris hosted the 2024 Summer Olympics. About 2.1 million people live in the city
        proper, and about 13 million in the wider metropolitan area.
```

In 2022 this was done with prompting and text parsing. Today it is built into the models. They emit **structured tool calls** instead of `Action:` text, and reasoning models do **interleaved thinking**: they think *between* tool calls, reflecting on each result before choosing the next action, not just once at the start. That is ReAct, trained in.

## Try it: step through a real loop

A coding agent fixes a failing test. Step through it and watch what goes into the context window on every call: the system prompt and tools, the task, each thought and tool call, and each tool result.

<agent-loop-stepper id="lab"></agent-loop-stepper>

**Things to try**

1. Step slowly and watch which items are **tool results**. They are the biggest consumers of context, which is why tool output design matters so much ([Chapter 6](./06_tools_mcp_and_skills.md)).
2. Notice that **every model call re-sends the whole context**. That is why the stable prefix (system prompt and tools) is cached, and why a long run costs far more than its last step.
3. Turn **Compaction** off and run to the end. Without it, the context overflows the window and the run fails. [Chapter 5](./05_context_engineering.md) covers compaction and the alternatives.

## The loop in code

Here is a complete loop using the Anthropic Python SDK. The model ID comes from an environment variable, and `run_tool` is your function that executes a tool by name:

```python
import os
from collections import deque

import anthropic

client = anthropic.Anthropic()
MODEL = os.environ["AGENT_MODEL"]
SYSTEM_PROMPT = "You are a coding agent. Reproduce problems before fixing them, and run the tests when you're done."
steering = deque()  # messages a user sends while the agent is working


def run_agent(task: str, tools: list[dict], run_tool, max_steps: int = 25) -> str:
    messages = [{"role": "user", "content": task}]
    for step in range(1, max_steps + 1):
        response = client.messages.create(            # THINK: one model call
            model=MODEL,
            max_tokens=16000,
            system=SYSTEM_PROMPT,
            tools=tools,
            messages=messages,
        )
        # Keep the whole assistant turn, thinking blocks included.
        messages.append({"role": "assistant", "content": response.content})

        if response.stop_reason in ("end_turn", "stop_sequence"):   # answered: done
            return "".join(b.text for b in response.content if b.type == "text")
        if response.stop_reason == "refusal":
            return "Stopped: the model declined this task."
        if response.stop_reason == "max_tokens":
            return "Stopped: the response hit max_tokens."
        if response.stop_reason == "pause_turn":       # a server-side tool paused: send it back
            continue

        results = []                                   # ACT: run every requested tool
        for block in response.content:
            if block.type != "tool_use":
                continue
            try:
                output = run_tool(block.name, block.input)
                results.append({"type": "tool_result", "tool_use_id": block.id, "content": output})
            except Exception as e:                     # errors go back to the model as data
                results.append({"type": "tool_result", "tool_use_id": block.id,
                                "content": f"Error: {e}", "is_error": True})
        while steering:                                # STEER: the user's notes ride along
            results.append({"type": "text", "text": f"Message from the user: {steering.popleft()}"})
        messages.append({"role": "user", "content": results})   # OBSERVE: results go back in
    return f"Stopped: no answer after {max_steps} steps."
```

Each branch handles a different **stop reason** the API can return:

- **`end_turn`**: the model answered without asking for a tool. This is the normal, happy exit.
- **`tool_use`**: the model wants one or more tools. Run them all, append the results in one user message, and loop. Several tool calls in one response are independent and can run in parallel.
- **`max_tokens`**: the response was cut off. Raise the limit, or ask for smaller steps.
- **`refusal`**: the model declined. Stop rather than retrying the same request.
- **`pause_turn`**: a server-side tool (such as provider-hosted web search) paused a long turn. Send the conversation back unchanged to let it continue.

Three details separate a robust loop from a demo:

- **Tool errors go back as data.** The `try` block turns any exception into a `tool_result` with `is_error: true`. The model reads "file not found" and tries another path, instead of the whole run crashing.
- **The whole assistant turn is kept**, including thinking blocks. Rebuilding it from just the text and tool calls breaks the model's reasoning across steps.
- **The loop is capped.** `max_steps` is a hard limit; production loops also cap tokens, cost and wall-clock time.

## When to stop

Knowing when to stop is one of the hardest parts of agent design. A **stop condition** is any rule that ends a run:

<div class="diagram">
<div class="diagram-title">Stop conditions</div>
<div class="diagram-grid cols-3">
  <div class="diagram-card green">
    <div class="card-icon">✅</div>
    <div class="card-title">Goal met</div>
    <div class="card-desc">The model answers without a tool call: the natural exit</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🔢</div>
    <div class="card-title">Step limit</div>
    <div class="card-desc">A hard cap on loop iterations stops runaway agents</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">💰</div>
    <div class="card-title">Budget</div>
    <div class="card-desc">A cap on tokens or cost, per run and per user</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">⏱️</div>
    <div class="card-title">Timeout</div>
    <div class="card-desc">A wall-clock limit, critical for anything a user waits on</div>
  </div>
  <div class="diagram-card red">
    <div class="card-icon">🛑</div>
    <div class="card-title">Repeated failure</div>
    <div class="card-desc">The same error several times in a row, or the same call with the same arguments</div>
  </div>
  <div class="diagram-card accent">
    <div class="card-icon">👤</div>
    <div class="card-title">Human</div>
    <div class="card-desc">The user interrupts, or an action needs approval first</div>
  </div>
</div>
</div>

> **Tip**: give the model a graceful way to finish before a hard limit hits. When a run is close to its step or token budget, add a short note after the tool results: "You're nearly out of budget: wrap up and report what you have." A partial answer with a clear list of what's missing beats a run that simply stops.

## Steering: changing course mid-run

Long runs need a way for people to redirect them without starting over. **Steering** means injecting a message, interrupting a tool call or editing the plan while the agent works. In coding agents you can type while the agent is busy ("use the existing date helper instead") and it adjusts at the next step.

The loop above supports this with the `steering` queue. Messages the user sends are appended as text *after* the tool results, so the model sees them at its next step, in the right order, without breaking the conversation's structure.

## Streaming: showing the loop as it runs

A loop that runs for minutes in silence feels broken. **Streaming** sends text, tool-call progress and status to the user as they happen. With the SDK, swap `create` for the `stream` helper and read events as they arrive. The final message is the same object as before, so the rest of the loop is unchanged:

```python
with client.messages.stream(model=MODEL, max_tokens=16000, system=SYSTEM_PROMPT,
                            tools=tools, messages=messages) as stream:
    for event in stream:
        if event.type == "content_block_start" and event.content_block.type == "tool_use":
            show_status(f"Running {event.content_block.name}…")
        elif event.type == "content_block_delta" and event.delta.type == "text_delta":
            show_text(event.delta.text)
    response = stream.get_final_message()
```

> **Warning**: some APIs can also stream *tool arguments* as they are generated (for example Anthropic's `eager_input_streaming` option, useful for large file writes). If you turn that on, validate the parsed arguments before running the tool, because a cut-off stream can leave them incomplete.

## Sync, background and long-running loops

<div class="diagram">
<div class="diagram-title">Where the loop runs</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">In the foreground</div>
    <ul>
      <li>The user watches and waits</li>
      <li>Streaming and steering matter most</li>
      <li>Seconds to tens of minutes</li>
      <li>Chat assistants, interactive coding agents</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">In the background</div>
    <ul>
      <li>The agent works while the user does something else</li>
      <li>Needs durable state, checkpoints and notifications</li>
      <li>Minutes to hours, often across several context windows</li>
      <li>Cloud coding agents, research agents, scheduled jobs</li>
    </ul>
  </div>
</div>
</div>

Long-running loops outlive a single context window. They rely on compaction, progress notes and checkpoints ([Chapter 5](./05_context_engineering.md) and [Chapter 17](./17_production_and_runtime.md)).

## The loop in frameworks

Every framework runs this loop for you; the differences are in how much control you keep:

| Framework | How the loop appears |
|-----------|-------------------|
| **Claude Agent SDK** | The Claude Code harness as a library: the loop, tools, context management and permissions built in |
| **OpenAI Agents SDK** | `Runner.run()` runs the loop, with `max_turns`, handoffs and guardrails |
| **Google ADK** | Agents and workflow agents (sequential, parallel, loop) run by a runner |
| **LangGraph** | The loop is a cycle in a state graph, with checkpoints at every step |
| **Your own code** | A `for` loop like the one above, where you control everything |

[Chapter 13](./13_agentic_frameworks.md) compares them in detail.

## Common loop anti-patterns

| Anti-pattern | Problem | Fix |
|-------------|---------|-----|
| **No step limit** | The agent loops forever, spending money | Always cap steps, tokens and time |
| **Crashing on tool errors** | One bad file path ends the run | Return errors to the model as tool results |
| **Context explosion** | Huge tool outputs fill the window | Truncate and paginate tool output; compact ([Chapter 5](./05_context_engineering.md)) |
| **Repeating the same call** | The agent retries the same thing with the same arguments | Detect repeats; nudge it to change approach or stop |
| **Dropping thinking or tool blocks** | The model loses its reasoning thread | Append the full assistant turn every time |
| **No trace** | You can't see why it did what it did | Log every step: call, tool, result, tokens |

## Key takeaways

- The **agent loop** is: call the model, run the tools it requests, feed the results back, repeat until a **stop condition**.
- **ReAct** (reason, act, observe) is now built into models as structured tool calls and **interleaved thinking**.
- Handle every **stop reason**, return **tool errors as data**, keep the **full assistant turn**, and **cap** the loop.
- **Streaming** keeps people informed; **steering** lets them redirect a run without restarting it.
- Every call re-sends the whole context, so the loop's cost and quality depend on what you put in that context. That's the next chapter.

## What's Next

Every turn of the loop re-sends the context window, and what is in that window decides what the model can do. Next: context engineering, the discipline of curating every token the model sees.

**Next: [Chapter 5 — Context Engineering →](./05_context_engineering.md)**

---

[← Previous: Chapter 3 — Anatomy of an Agent](./03_anatomy_of_an_agent.md) · [Next: Chapter 5 — Context Engineering →](./05_context_engineering.md)

*Last updated: December 2026*
