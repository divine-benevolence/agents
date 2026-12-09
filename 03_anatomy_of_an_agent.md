[← Back to Table of Contents](./README.md)

# Chapter 3 — Anatomy of an Agent

## Agent = model + harness

An agent has two halves. The **model** is the LLM: it reads everything in its context and produces text, reasoning and tool calls. The **harness** is all the code around it that turns those outputs into an agent: the loop, the tools and their execution, context management, memory, permissions and recovery from errors.

This split matters more than it first appears. **The same model in two different harnesses can behave like two different agents.** Public benchmark scores move by large margins when only the harness changes ([Chapter 18](./18_evaluation.md)), and much of what made 2025's coding agents good was harness engineering: better tools, better context management, better checkpoints. When an agent fails, the fix is often in the harness, not the model.

<div class="diagram">
<div class="diagram-title">The parts of an agent</div>
<div class="layer-stack">
  <div class="layer purple">🧠 Model <small>reads the context; produces reasoning, text and tool calls</small></div>
  <div class="layer blue">🪟 Context <small>system prompt, instructions, history, tool results, retrieved knowledge: everything the model sees on a call</small></div>
  <div class="layer green">🔧 Tools <small>the action space: search, files, code execution, APIs, a browser</small></div>
  <div class="layer accent">🔁 Control loop <small>calls the model, runs tools, feeds results back, decides when to stop</small></div>
  <div class="layer orange">💾 Memory <small>what persists beyond one context window: notes, files, a memory store</small></div>
  <div class="layer pink">🗺️ Planning <small>breaking goals into steps, tracking progress, re-planning</small></div>
  <div class="layer red">🛡️ Guardrails <small>permissions, sandboxes, budgets, approvals</small></div>
</div>
</div>

Everything above the model belongs to the harness. The rest of this chapter takes the parts one at a time, and the rest of the guide goes deep on each.

## The model

The model is the reasoning engine. On every call it reads the current context and decides what to do next: answer, ask a question, or call one or more tools.

Model names change every few months, so rather than a list that will soon be out of date, here are the properties that matter for agents:

| Property | Why it matters |
|-----------|----------------|
| **Reliable tool calling** | Tool calls must match their schemas, with sensible arguments, every time |
| **Instruction following** | Agents depend on rules in the system prompt being followed many steps later |
| **Reasoning, including between tool calls** | Multi-step problems need thinking about each result before the next action ([Chapter 4](./04_the_agent_loop.md)) |
| **Long-context quality** | Not just a big window, but staying accurate as it fills ([Chapter 5](./05_context_engineering.md)) |
| **Training for agentic work** | Models trained with RL on real tasks are far better at finishing them ([Chapter 20](./20_training_agentic_models.md)) |
| **Cost and speed** | Agents make many calls, so price and latency multiply |

> **Tip**: many systems use more than one model: a strong model for planning and hard steps, and a faster, cheaper one for routine work such as summarising tool output or running subagents ([Chapter 15](./15_build_a_multi_agent_orchestrator.md)). Choose by running your own evals, not by leaderboard position.

## Context: everything the model sees

A model has no memory between calls. On every call, it knows only what is in its **context window**. Assembling that context is the core job of the harness, and doing it well is called **context engineering** ([Chapter 5](./05_context_engineering.md)).

The most stable part of the context is the **system prompt**: the standing instructions that define the agent's role, rules, tools and style. A good one is specific about what matters and quiet about what doesn't:

```text
You are a support agent for Acme's billing system.

Goal: resolve the customer's billing question, or hand off to a human with a clear summary.

How to work:
- Look up the account before answering anything about it. Never guess amounts or dates.
- Refunds up to $50 you can issue yourself. Larger refunds need human approval:
  use request_approval and tell the customer it is being reviewed.
- If the customer asks about something outside billing, say so and offer a handoff.

Style: short, plain sentences. Quote amounts exactly as the system shows them.
```

Notice what it contains: the goal, the rules that matter (with the reason for the risky ones), what to do at the edges, and the style. It does not list every tool and parameter; the tool definitions do that.

## Tools: the action space

Tools give agents the ability to act. The set of tools you expose defines the agent's **action space**, everything it can possibly do. A tool is a function plus a description the model reads, with a schema for its arguments:

```json
{
  "name": "lookup_account",
  "description": "Get a customer's billing account: plan, balance, last 5 invoices and refund history. Use before answering any question about a specific account.",
  "input_schema": {
    "type": "object",
    "properties": {
      "email": { "type": "string", "description": "The customer's account email" }
    },
    "required": ["email"]
  }
}
```

Providers wrap this in slightly different envelopes, but the core is always a name, a description and a JSON Schema. The description is a prompt: it tells the model *when* to use the tool, not only what it does.

<div class="diagram">
<div class="diagram-title">Common kinds of tool</div>
<div class="diagram-grid cols-3">
  <div class="diagram-card">
    <div class="card-icon">🔍</div>
    <div class="card-title">Search and fetch</div>
    <div class="card-desc">Web search, documentation lookup, retrieval over your own data</div>
  </div>
  <div class="diagram-card">
    <div class="card-icon">📁</div>
    <div class="card-title">Files</div>
    <div class="card-desc">Read, write and edit files; the workhorse of coding agents</div>
  </div>
  <div class="diagram-card">
    <div class="card-icon">💻</div>
    <div class="card-title">Code and shell</div>
    <div class="card-desc">Run code or commands in a sandbox. Code makes the action space nearly unbounded</div>
  </div>
  <div class="diagram-card">
    <div class="card-icon">🌐</div>
    <div class="card-title">APIs and MCP servers</div>
    <div class="card-desc">Any service, often connected through the Model Context Protocol</div>
  </div>
  <div class="diagram-card">
    <div class="card-icon">🖥️</div>
    <div class="card-title">Computer use</div>
    <div class="card-desc">Screenshots, clicks and typing to operate apps that have no API</div>
  </div>
  <div class="diagram-card">
    <div class="card-icon">🤝</div>
    <div class="card-title">Other agents</div>
    <div class="card-desc">Subagents and remote agents, called like tools</div>
  </div>
</div>
</div>

> **Deep dive**: [Chapter 6 — Tools, MCP & Skills](./06_tools_mcp_and_skills.md)

## The environment

The **environment** is everything the agent acts on and observes: a file system, a browser, a database, an API, a user. Tools are the agent's interface to it; observations are what comes back.

Thinking in terms of the environment helps with three practical questions. **What state can the agent change?** That is your blast radius, and the reason for sandboxes. **What can it observe?** An agent that can run the tests can check its own work; one that can't is guessing. **Can it be reset?** Resettable environments make evals and retries possible, and they are exactly what training uses ([Chapter 20](./20_training_agentic_models.md)).

## The control loop

The loop is the heartbeat: call the model, run the tools it asks for, feed the results back, repeat until done or a limit is reached. It also decides the questions the model can't be trusted to decide alone: how many steps are allowed, what happens when a tool fails, when to ask a human.

> **Deep dive**: [Chapter 4 — The Agent Loop](./04_the_agent_loop.md), with an interactive stepper.

## Memory

A context window is finite, and it is gone when the session ends. **Memory** is how agents keep what matters beyond that:

<div class="diagram">
<div class="diagram-title">Layers of memory</div>
<div class="layer-stack">
  <div class="layer purple">🧠 Working memory <small>the current context window</small></div>
  <div class="layer blue">📝 Session notes <small>a progress file or to-do list the agent maintains as it works</small></div>
  <div class="layer accent">📚 Long-term memory <small>facts, preferences and lessons stored across sessions</small></div>
  <div class="layer orange">🌍 External knowledge <small>documents, databases and the web, retrieved on demand</small></div>
</div>
</div>

Modern agents lean heavily on simple, file-based memory: a notes file, a to-do list, a `CLAUDE.md` or `AGENTS.md` of project conventions. They are easy to inspect and correct.

> **Deep dive**: [Chapter 7 — Memory Systems](./07_memory_systems.md)

## Planning

Planning is how agents turn a goal into steps and keep track of them. It ranges from implicit (the model thinks before each action) to explicit (the agent writes a plan, follows it and revises it). Modern harnesses often make the plan visible: a to-do list the agent updates as it works, or a *plan mode* in which it proposes an approach for a person to approve before it changes anything.

> **Deep dive**: [Chapter 8 — Planning & Reasoning](./08_planning_and_reasoning.md)

## Guardrails

Guardrails decide what the agent is *allowed* to do: which tools it has, which files and hosts it can reach, which actions need approval, and how much time and money it can spend. They belong in the harness, enforced in code, not left to the model's judgment.

> **Deep dive**: [Chapter 19 — Safety & Security](./19_safety_and_security.md)

## Putting it together: a coding agent at work

Ask a coding agent to "add a dark mode toggle to the settings page", and every part shows up:

1. **Context**: the harness loads the system prompt, the project's `AGENTS.md` conventions and the user's request.
2. **Planning**: the model writes a short to-do list: find the theme code, add CSS variables, add the toggle, test.
3. **Tools and environment**: it searches the codebase, reads the settings component and the stylesheet, then edits both files.
4. **Control loop**: after each tool result, the model decides the next step. It runs the tests; one fails.
5. **Self-correction**: it reads the failure, fixes a missing import and reruns. The tests pass.
6. **Memory**: it ticks off the to-do items, and notes in the project file that theme colours live in CSS variables.
7. **Guardrails**: file edits happen inside the workspace; a command that would push to the remote asks the user first.

That is the anatomy in action. Every agent, from a support bot to a team of research agents, is some arrangement of these parts.

## Key takeaways

- **Agent = model + harness.** The harness (loop, tools, context, memory, guardrails) is where most of the engineering lives, and where most fixes are.
- Choose models by the properties that matter for agents (tool calling, instruction following, reasoning between steps, long-context quality, cost) and by your own evals.
- The **context** is all the model knows on each call; the **system prompt** is its most stable part.
- **Tools** define the action space; the **environment** is what the agent changes and observes.
- Memory, planning and guardrails make agents work over long tasks, and safely.

## What's Next

Now let's look closely at the engine that drives all of this: the agent loop. How does an agent decide when to think, when to act, and when to stop?

**Next: [Chapter 4 — The Agent Loop →](./04_the_agent_loop.md)**

---

[← Previous: Chapter 2 — History & Evolution](./02_history_and_evolution.md) · [Next: Chapter 4 — The Agent Loop →](./04_the_agent_loop.md)

*Last updated: December 2026*
