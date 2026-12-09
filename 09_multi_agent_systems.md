[← Back to Table of Contents](./README.md)

# Chapter 9 — Multi-Agent Systems

A **multi-agent system** is several LLM agents, each with its own context, instructions and tools, working on one task. It is the most hyped idea in the field and one of the most misused. Done well, it finishes broad tasks faster and better than any single agent. Done badly, it multiplies cost, loses information at every hand-off, and fails in ways that are hard to debug.

This chapter covers *why* and *when* to use more than one agent, the primitives every multi-agent system is built from, and the main topologies, with an interactive playground to compare them. The next three chapters go deeper: orchestration engineering (Chapter 10), swarms (Chapter 11), and the protocols that connect agents (Chapter 12).

## Why more than one agent?

The case for multiple agents isn't that "a team of experts is better than one generalist". One capable model can play every role. The real reasons are about **context**, **parallelism** and **independence**:

<div class="diagram">
<div class="diagram-title">What multiple agents actually buy you</div>
<div class="diagram-grid cols-3">
  <div class="diagram-card blue">
    <div class="card-icon">🧹</div>
    <div class="card-title">Context isolation</div>
    <div class="card-desc">A subagent can read 200 files and return a one-page summary. The parent's context stays clean, which keeps it smart for longer.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">⚡</div>
    <div class="card-title">Parallelism</div>
    <div class="card-desc">Independent subtasks run at the same time. Ten searches in parallel take about as long as one.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🔎</div>
    <div class="card-title">Independence</div>
    <div class="card-desc">A reviewer with a fresh context isn't anchored on the author's reasoning, so it catches mistakes the author can't see.</div>
  </div>
</div>
</div>

Anthropic's multi-agent research system shows both the upside and the price. A lead agent with parallel subagents outperformed a single agent by **90.2%** on Anthropic's internal research evaluation. But the system used about **15×** the tokens of a chat interaction (a single agent uses about 4×), and in Anthropic's analysis, the amount of tokens spent explained most of the difference in performance. Multiple agents are largely a way to spend more tokens usefully, in parallel, without overflowing any one context.

### The case against

In June 2025, Cognition (the makers of Devin) published *Don't Build Multi-Agents*. Its argument: **actions carry implicit decisions**. When two agents build parts of the same thing in parallel, each makes unspoken choices about style, assumptions and interfaces, and the parts don't fit together. Their advice was to share full context and traces, and to prefer a single agent with good context management for work that must be coherent. In April 2026 they reported that their objections still hold for agents writing in parallel, while patterns where several agents contribute *information* but a single agent does the *writing* now work well.

The two positions agree more than they disagree:

- **Reading is easy to parallelise.** Searching, investigating, reviewing, testing and gathering evidence split cleanly into independent subtasks.
- **Writing is hard to parallelise.** Code, documents and designs need one consistent set of decisions.

> **Key idea**: use multiple agents to *gather and check*, and keep *decisions and writing* with one agent. When writes must be split, give each agent a clearly separate piece with a defined interface (Chapter 10).

## The primitives

Every topology is assembled from a handful of building blocks:

| Primitive | What it is | Example |
|---|---|---|
| **Subagent** | An agent spawned by another for a focused task. Fresh context, own tools, returns a condensed result | A coding agent spawns an "explore" subagent to find all callers of a function |
| **Agent-as-tool** | An agent wrapped as a tool. The caller keeps control and gets the result back | `delegate(brief)` returns a report |
| **Handoff** | Control moves to another agent, which takes over the conversation | Triage passes a customer to the billing agent |
| **Shared state** | A data structure every agent reads and updates | A graph's state object, a task board |
| **Blackboard** | A shared workspace agents read and write instead of messaging each other | A findings document that several researchers append to |
| **Message passing** | Agents send each other messages directly | A group chat; agent-to-agent protocols (Chapter 12) |

### A subagent in 30 lines

Agent-as-tool is the most useful primitive, and the simplest. Using the loop from Chapter 4 and the registry from Chapter 6:

```python
from loop import run_agent                   # Chapter 4
from registry import definitions, run_tool   # Chapter 6: the tools a worker gets

DELEGATE_TOOL = {
    "name": "delegate",
    "description": (
        "Give a self-contained subtask to a subagent. It starts with an empty context, "
        "works with its own tools, and returns only a short report. Use it for searches "
        "and investigations whose details you don't need to keep. The subagent cannot "
        "see this conversation, so the brief must contain everything it needs."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "brief": {"type": "string",
                      "description": "The objective, the relevant context, and what to report back"},
        },
        "required": ["brief"],
        "additionalProperties": False,
    },
}


def delegate(brief: str) -> str:
    # A fresh run_agent call: new context, its own tools, its own step budget.
    return run_agent(brief + "\n\nFinish with a report of at most 200 words.",
                     definitions(), run_tool, max_steps=15)


def lead_tools(name: str, args: dict) -> str:
    if name == "delegate":
        return delegate(**args)
    return run_tool(name, args)


# The lead gets its own tools plus the ability to delegate:
# run_agent(task, definitions() + [DELEGATE_TOOL], lead_tools)
```

Three things make this work, or fail:

- **The brief is everything.** The subagent sees nothing but the brief. "Look into the billing bug" produces vague work. "Find every place `charge()` is called, list file and line, and note any caller that ignores its return value" produces useful work. Chapter 10 covers how to write briefs.
- **The report is a compression.** Asking for a short report keeps the parent's context clean. It also means detail is lost: the **telephone-game effect**. Ask for what the parent needs to decide, plus pointers (file paths, URLs) for anything it may need to check.
- **Parallelism needs a parallel loop.** The model can call `delegate` several times in one turn, but Chapter 4's loop runs tool calls one at a time. Run a turn's calls concurrently, as Chapter 15's orchestrator does, to get the speed-up.

### Agent-as-tool vs. handoff

<div class="diagram">
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">🧰 Agent-as-tool</div>
    <ul>
      <li>The caller stays in charge and gets a result back</li>
      <li>The worker sees only its brief</li>
      <li>Good for: research, exploration, review, any subtask</li>
      <li>Risk: detail lost in the summary</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🤝 Handoff</div>
    <ul>
      <li>The new agent takes over, usually including the conversation</li>
      <li>The first agent steps aside</li>
      <li>Good for: routing a user to the right specialist</li>
      <li>Risk: nobody owns the overall outcome</li>
    </ul>
  </div>
</div>
</div>

## Topologies

Here are the shapes you will meet, from the simplest to the most decentralised. Most production systems use one of the first three.

<div class="diagram">
<div class="diagram-title">Common multi-agent topologies</div>
<div class="diagram-grid cols-2">
  <div class="diagram-card accent">
    <div class="card-icon">➡️</div>
    <div class="card-title">Sequential pipeline</div>
    <div class="card-desc">Fixed stages, each transforming the last one's output: research → draft → edit. Predictable and easy to test, with no parallelism. Really a workflow with agents as steps.</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">🎯</div>
    <div class="card-title">Orchestrator-workers</div>
    <div class="card-desc">A lead plans dynamically, sends briefs to parallel workers, and synthesises their reports. The workhorse for research, audits and broad analysis.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🧭</div>
    <div class="card-title">Supervisor / router</div>
    <div class="card-desc">A central agent decides which specialist acts next, turn by turn, until the task is done. Common in support and operations workflows.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🏢</div>
    <div class="card-title">Hierarchical</div>
    <div class="card-desc">Supervisors of supervisors. Scales to very large tasks, but adds latency and loses detail at every level.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🔀</div>
    <div class="card-title">Handoff network</div>
    <div class="card-desc">No centre: each agent passes control to whichever peer fits next. Natural for conversations that move between specialists.</div>
  </div>
  <div class="diagram-card pink">
    <div class="card-icon">💬</div>
    <div class="card-title">Group chat</div>
    <div class="card-desc">Agents share one thread and take turns: round-robin, picked by a selector model, or by a manager. Popularised by AutoGen. Flexible, but chatty and hard to steer.</div>
  </div>
  <div class="diagram-card red">
    <div class="card-icon">⚖️</div>
    <div class="card-title">Debate and juries</div>
    <div class="card-desc">Several agents answer independently, critique each other, and a judge or vote decides (Du et al., 2023). Helps with contested judgements, but agents built on the same model often share blind spots.</div>
  </div>
  <div class="diagram-card yellow">
    <div class="card-icon">📋</div>
    <div class="card-title">Blackboard / peer team</div>
    <div class="card-desc">Agents coordinate through a shared task board or workspace, claiming work they can do. The basis of agent teams and swarms (Chapter 11).</div>
  </div>
</div>
</div>

Two more patterns appear in the literature. **Mixture-of-agents** (Wang et al., 2024) stacks layers of models, each improving on all the previous layer's answers, with a final aggregator. The **contract-net protocol** (Smith, 1980) is a classic from multi-agent research: a manager announces a task, agents bid, and the best bid wins. Both ideas reappear in modern routing and market-style systems.

## Try it: the orchestration playground

The same research task, split into subtasks, runs through seven topologies. Each run shows a timeline per agent, total tokens, peak context per agent, and what happens when something fails. The cost model is illustrative, not a benchmark, but the *shape* of the trade-offs is real.

<orchestration-playground id="lab"></orchestration-playground>

Things to try:

- **Compare Single with Orchestrator** at 8 subtasks. How much faster is the orchestrator, and how many more tokens does it use? Which agent has the largest peak context in each?
- **Raise the subtasks to 12.** Watch the single agent's peak context grow. That growth is where context rot sets in.
- **Inject a failure** in Pipeline, then in Hierarchy. Which topology contains the damage, and which stalls everything downstream?
- **Run Handoffs on a research task.** Why is there no speed-up, and why does it cost so much? Then think about the customer-support task where handoffs *are* the right choice.
- **Run Debate.** What do you get for roughly double the tokens, and when would that be worth paying for?

## How multi-agent systems fail

The MAST study (Cemri et al., 2025) analysed failed runs from popular multi-agent frameworks and grouped 14 failure modes into three categories:

| Category | Typical failures | What helps |
|---|---|---|
| **Specification and system design** | Agents ignore their role, repeat steps, lose the conversation history, don't know when they are done | Clear roles and briefs, explicit done-criteria, step budgets |
| **Inter-agent misalignment** | Agents withhold information, ignore each other's input, drift from the task, reset the conversation | Structured hand-off formats, shared state, one owner per decision |
| **Task verification and termination** | Stopping too early, no or incomplete verification, wrong verification | Independent verifiers, tests, a final check against the original request |

Notice that almost none of these are "the model wasn't smart enough". They are design and engineering failures, and Chapter 10 is about fixing them.

Two systemic risks deserve names:

- **Error cascades.** One agent's wrong output becomes another's trusted input. Validate at every boundary, and treat other agents' outputs as data, not instructions.
- **Cost explosions.** Agents that spawn agents can multiply without limit. Set budgets for depth, number of agents, tokens and wall-clock time.

## When to go multi-agent

<div class="diagram">
<div class="diagram-title">A decision guide</div>
<div class="flow">
  <div class="flow-node accent wide">Can one agent with good context management do it? <small>Usually yes. Start here, and measure.</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">no: it's too broad, too slow, or the context overflows</div>
  <div class="flow-node blue wide">Does it split into independent subtasks? <small>Searches, files, sources, test cases, documents to review</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">yes</div>
  <div class="flow-node green wide">Is the task valuable enough to pay several times more tokens? <small>Research, audits, migrations, high-stakes analysis</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">yes</div>
  <div class="flow-node purple wide">Orchestrator-workers, with one agent owning the final write-up</div>
</div>
</div>

| Situation | Recommendation |
|---|---|
| Simple question, a few tool calls | Single agent |
| Long coding task in one codebase | Single agent, plus subagents for exploration and review |
| Broad research across many sources | Orchestrator-workers |
| Customer conversations that move between departments | Handoffs, or a router with specialists |
| Well-understood multi-stage process | Sequential pipeline (a workflow) |
| High-stakes judgement | A second, independent reviewer agent, or a small jury |
| Hundreds of independent items (files, tickets, records) | Many parallel workers on a task board (Chapter 11) |

> **Rule of thumb**: add agents to *isolate context* and to *parallelise reading*. Don't add agents to simulate an org chart.

## Key takeaways

- Multiple agents buy context isolation, parallelism and independent checking, at several times the token cost.
- Reading and gathering parallelise well; writing and decisions don't. Keep one agent responsible for coherent output.
- Agent-as-tool (subagents) is the most useful primitive: a fresh context, a complete brief, and a short report back.
- Know the topologies: pipeline, orchestrator-workers, supervisor, hierarchy, handoffs, group chat, debate, blackboard. Most real systems use the first three.
- Multi-agent failures are mostly specification, alignment and verification problems, not model problems.
- Start with a single agent, and add agents only when you can point to the limit they remove.

## What's Next

Choosing a topology is the easy part. Next we look at the engineering that makes it work: decomposing tasks into graphs, writing briefs, fan-out and fan-in, shared state, and designing for failure.

**Next: [Chapter 10 — Orchestration Engineering →](./10_orchestration_engineering.md)**

---

[← Previous: Chapter 8 — Planning & Reasoning](./08_planning_and_reasoning.md) · [Next: Chapter 10 — Orchestration Engineering →](./10_orchestration_engineering.md)

*Last updated: December 2026*
