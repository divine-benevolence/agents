[← Back to Table of Contents](./README.md)

# Chapter 1 — What Are Agents?

> *"An agent is anything that can be viewed as perceiving its environment through sensors and acting upon that environment through actuators."*
> — Stuart Russell & Peter Norvig, *Artificial Intelligence: A Modern Approach*

## The big idea

An **AI agent** is a system in which a large language model (LLM) decides, step by step, which actions to take toward a goal. It observes the results and keeps going until it judges the goal met. Simon Willison's one-line definition has become the common one: **an agent runs tools in a loop to achieve a goal.**

A chatbot answers. An agent *does*: it searches, reads files, runs code, calls APIs, checks its own work and tries again, often for dozens or hundreds of steps without a person approving each one.

<div class="diagram">
<div class="diagram-title">Chatbot vs. agent</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">💬 Chatbot</div>
    <ul>
      <li>Receives a prompt</li>
      <li>Generates one response</li>
      <li>Waits for the next prompt</li>
      <li>Knows only what is in its training data and the conversation</li>
      <li>Cannot change anything in the world</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🤖 Agent</div>
    <ul>
      <li>Receives a goal</li>
      <li>Decides what to do first</li>
      <li>Uses tools: search, code, files, APIs</li>
      <li>Observes the results and adapts</li>
      <li>Loops until the goal is met, or a limit is hit</li>
    </ul>
  </div>
</div>
</div>

## Workflows and agents

Anthropic's widely cited guide *Building Effective Agents* (December 2024) draws a line that is worth keeping straight:

- In a **workflow**, LLM calls are stitched together along code paths *you* define. Your code owns the control flow; the model fills in the steps. "Classify the ticket, then draft a reply with the template for that class" is a workflow.
- In an **agent**, the model directs its own process. It decides which tool to call next, when to change approach, and when it is done.

Both are "agentic systems", and both are useful. Workflows are cheaper, faster and more predictable. Agents handle open-ended problems where you can't predict the steps in advance, such as fixing a bug in an unfamiliar codebase or researching a question whose answer could be anywhere. [Chapter 16](./16_agentic_design_patterns.md) covers both in depth and includes a lab that helps you pick.

## The autonomy spectrum

Real systems sit somewhere on a spectrum. Each step up buys flexibility and costs predictability:

<div class="diagram">
<div class="diagram-title">The autonomy spectrum</div>
<div class="layer-stack">
  <div class="layer purple">🌙 Long-running background agent <small>works for hours across many context windows; checks in when done or stuck</small></div>
  <div class="layer blue">🤖 Agent <small>the model chooses its own steps and tools in a loop</small></div>
  <div class="layer accent">🔀 Agentic workflow <small>fixed code paths; the model fills in steps and makes routing choices</small></div>
  <div class="layer orange">🔧 Augmented LLM <small>one call with retrieval or a tool or two</small></div>
  <div class="layer">💬 Single LLM call <small>prompt in, text out</small></div>
</div>
</div>

In 2026 every level is in production. Coding agents such as Claude Code, Codex and Cursor work through multi-hour tasks; deep-research agents read hundreds of sources; computer-use agents operate browsers and desktop apps; and teams of agents coordinate on large jobs ([Chapters 9–11](./09_multi_agent_systems.md)). But the most common production systems are still workflows and augmented LLMs, because most tasks don't need more.

## When to use an agent, and when not to

| Use an agent when… | Prefer a workflow or a single call when… |
|---|---|
| The steps can't be known in advance | The steps are known and stable |
| The task needs **external information or actions** (search, files, APIs) | Everything needed is already in the prompt |
| Each step depends on what the last one found | A fixed pipeline handles it |
| Work can be **checked and retried**: write code → run tests → fix | There's no way to verify the result automatically |
| The value of success justifies more cost and latency | Speed and cost per request dominate |

> **Warning**: errors compound. If each step of an agent is 95% reliable, a 20-step task with no error correction succeeds only about 36% of the time (0.95<sup>20</sup>). Agents work in practice because they *observe and correct*: they run the tests, read the error and try again. Give an agent a way to check its work, or prefer a workflow.

Three more reasons to start simpler:

- **Cost and latency.** An agent makes many model calls per task; a workflow may make two.
- **Predictability.** Workflows behave the same way each time, which makes them easier to test, audit and explain.
- **Risk.** An agent with tools can do damage. The more autonomy, the more you need sandboxes, permissions and monitoring ([Chapter 19](./19_safety_and_security.md)).

## A minimal agent

Here is the whole idea in a dozen lines of Python. `llm` stands for any model API that supports tool calling; `tools` maps tool names to ordinary functions:

```python
def run_agent(goal: str, llm, tools: dict, max_steps: int = 20) -> str:
    messages = [{"role": "user", "content": goal}]
    for _ in range(max_steps):                    # always cap the loop
        reply = llm(messages, tools=tools)        # 1. think: the model decides what to do
        messages.append(reply.message)
        if not reply.tool_calls:                  # no action requested: it's done
            return reply.text
        for call in reply.tool_calls:             # 2. act: run each requested tool
            result = tools[call.name](**call.args)
            messages.append(tool_result(call.id, result))  # 3. observe: feed results back
    return "Stopped: step limit reached."
```

That is the essence of every agent: **call the model → run the actions it asks for → feed the results back → repeat**, with a limit so it can't loop forever. Everything else in this guide, from context management and memory to planning, multi-agent orchestration and safety, is built around this loop. [Chapter 4](./04_the_agent_loop.md) takes it apart step by step (with an interactive stepper), and [Chapter 14](./14_build_your_first_agent.md) builds a real one.

## Grounding and hallucination

An LLM on its own answers from memory, and when memory runs out it can produce a **hallucination**: confident output with no evidence behind it. In agents, hallucination takes new forms: invented tool results, file paths that don't exist, API parameters that were never documented.

Tools are the main antidote. An agent that searches, reads the actual file or queries the database can **ground** its answer in evidence, and can cite it. A well-built agent is expected to *check* rather than *recall*: read the file before editing it, run the code before claiming it works.

## Key terms

| Term | Meaning |
|------|---------|
| **Agent** | A system in which an LLM decides its own steps, uses tools in a loop, and stops when it judges the goal met |
| **Agentic workflow** | LLM calls along code paths you define; your code owns the control flow |
| **Autonomy spectrum** | The range from a single LLM call to long-running background agents |
| **Tool** | A function the agent can call: search, read a file, run code, call an API |
| **Agent loop** | The think → act → observe cycle that drives every agent |
| **Grounding** | Tying outputs to real evidence rather than the model's memory |
| **Hallucination** | Confident output not supported by evidence |

Every term in this guide is collected in the [glossary](https://divine-benevolence.github.io/agents/glossary.html), with a concept map and flashcards.

## Key takeaways

- An agent is an LLM using **tools in a loop** to reach a goal, deciding its own steps.
- **Workflows** (your code decides the path) and **agents** (the model decides) are both useful; start with the simplest one that works.
- Errors compound over many steps, so agents need ways to **check and correct** their work.
- Tools let agents **ground** their answers in evidence instead of memory.

## What's Next

Agents didn't appear overnight. Next: the ideas and breakthroughs, from ELIZA to reasoning models and agent swarms, that led here.

**Next: [Chapter 2 — History & Evolution →](./02_history_and_evolution.md)**

---

[Next: Chapter 2 — History & Evolution →](./02_history_and_evolution.md)

*Last updated: December 2026*
