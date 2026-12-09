[← Back to Table of Contents](./README.md)

# Chapter 11 — Agent Swarms

In [Chapter 10](./10_orchestration_engineering.md), one lead agent decided everything. A **swarm** loosens that control. Many agents work at once, each with a narrow view, and coordinate mostly through a *shared environment*, such as a task board, a git repository or a mailbox, rather than through a boss. When it works, the result emerges from the group: more work done in parallel than any single agent or single lead could manage.

"Swarm" is used loosely in 2026, so this chapter separates three quite different things that share the name, then shows the engineering they have in common.

## The idea comes from nature

Ant colonies find short paths to food, and termites build ventilated mounds, without any individual knowing the plan. Biologists call the mechanism **stigmergy** (a term coined by Pierre-Paul Grassé in 1959): individuals coordinate by *changing their shared environment*, and others respond to those changes. An ant lays pheromone on a good trail; more ants follow it and lay more pheromone; the trail strengthens. Craig Reynolds' *Boids* (1987) showed that realistic flocking emerges from three local rules, and Marco Dorigo turned ant foraging into an optimisation algorithm (ant colony optimisation, 1992).

Three ideas carry over directly to LLM agents:

- **Self-organisation**: order arises from local decisions, not a central plan.
- **Emergent behaviour**: the group does things no individual was told to do, good and bad.
- **Stigmergy**: the environment is the communication channel.

<div class="diagram">
<div class="diagram-title">Stigmergy, then and now</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">🐜 Ant colony</div>
    <ul>
      <li>Shared environment: the ground</li>
      <li>Signal: pheromone trails</li>
      <li>Local rule: follow strong trails, reinforce good ones</li>
      <li>Emergent result: shortest path to food</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🤖 Agent swarm</div>
    <ul>
      <li>Shared environment: task board, repo, files</li>
      <li>Signal: task status, commits, test results, notes</li>
      <li>Local rule: claim an unblocked task, finish it, unblock others</li>
      <li>Emergent result: a large job done in parallel</li>
    </ul>
  </div>
</div>
</div>

## Three kinds of LLM swarm

<div class="diagram">
<div class="diagram-title">What people mean by "swarm"</div>
<div class="diagram-grid cols-3">
  <div class="diagram-card blue">
    <div class="card-icon">🔀</div>
    <div class="card-title">Handoff swarms</div>
    <div class="card-desc">Specialists pass control (and the conversation) to each other. One agent is active at a time. Built for routing, not speed.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">📋</div>
    <div class="card-title">Peer teams on a shared board</div>
    <div class="card-desc">Several full agents claim tasks from a shared list, message each other, and work in parallel.</div>
  </div>
  <div class="diagram-card pink">
    <div class="card-icon">🐝</div>
    <div class="card-title">Massively parallel subagents</div>
    <div class="card-desc">A trained orchestrator spawns tens to a hundred short-lived subagents at once and merges their results.</div>
  </div>
</div>
</div>

### 1. Handoff swarms

OpenAI's **Swarm** (2024) was a small educational framework built on two ideas. A **routine** is an agent's instructions plus the tools it needs. A **handoff** is a tool call that transfers the conversation to another agent. Swarm's ideas became the handoff mechanism in the OpenAI Agents SDK:

```python
from agents import Agent, Runner

billing = Agent(name="Billing", instructions="Answer billing questions. Check the invoice before replying.")
refunds = Agent(name="Refunds", instructions="Process refunds under $200. Escalate anything larger.")
triage = Agent(
    name="Triage",
    instructions="Work out what the customer needs and hand off to the right specialist.",
    handoffs=[billing, refunds],
)

result = Runner.run_sync(triage, "I was charged twice for order #4411")
print(result.final_output)
```

Handoff swarms are decentralised in the sense that no orchestrator plans the whole job: each agent decides whom to pass to. But only one agent works at a time, so they bring **no speed-up**, and every hand-off carries the growing conversation along. Use them for conversations that move between specialists (support, intake, triage), not for parallel work.

### 2. Peer teams on a shared board

A peer team is several full agents, each with its own context window, tools and sandbox, coordinating through two things:

- A **shared task list**: tasks with statuses, owners and dependencies. Agents claim unblocked tasks, mark them done, and so unblock others.
- A **mailbox** per agent: peers send each other direct messages ("I changed the parser API; update your call sites") without routing everything through a lead.

<div class="diagram">
<div class="diagram-title">A peer team around a shared board</div>
<div class="flow">
  <div class="flow-node accent wide">🧭 Lead <small>Writes the initial task list, answers questions, reviews the end result</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-h">
    <div class="flow-node">📥 Open <small>t4 · t5 · t6 (needs t2)</small></div>
    <div class="flow-node yellow">⏳ Claimed <small>t2 → A · t3 → B</small></div>
    <div class="flow-node green">✅ Done <small>t1</small></div>
  </div>
  <div class="flow-arrow"></div>
  <div class="flow-h">
    <div class="flow-node purple">🤖 Teammate A <small>own context + worktree</small></div>
    <div class="flow-node purple">🤖 Teammate B <small>own context + worktree</small></div>
    <div class="flow-node purple">🤖 Teammate C <small>idle → claims t4</small></div>
  </div>
</div>
</div>

Claude Code's **agent teams** (an experimental feature, off by default) work this way. A lead spawns teammates; each is a full agent session with its own context. They share a task list with dependencies, claim tasks from it so two teammates don't take the same one, and message each other directly. The difference from subagents is that teammates talk *to each other*, not only to the lead.

**Case study: a C compiler built by 16 agents.** In early 2026 an Anthropic researcher ran 16 agents in parallel, each in its own container, on one shared git repository, to write a C compiler in Rust from scratch. Over about two weeks, nearly 2,000 agent sessions and just under $20,000 of API usage, they produced a compiler of around 100,000 lines that could build a bootable Linux kernel for x86, ARM and RISC-V, and compile projects such as SQLite, PostgreSQL and Redis. There was no orchestrator agent. The coordination was deliberately simple, and pure stigmergy:

- An agent **claimed a task by committing a small lock file** to the shared repository. If two agents raced for the same task, git's own synchronisation made the second push fail, and that agent picked something else.
- Agents pulled, merged each other's changes, fixed conflicts and pushed: the repository *was* the shared environment.
- A large, reliable **test suite was the swarm's compass**. Without a high-quality verifier, parallel agents would just have produced parallel bugs.

Its most useful lesson was about the limits of parallelism. When the task became "compile the Linux kernel", it was one giant task, and every agent hit the same bug at the same time and overwrote each other's fixes. Parallelism collapsed until the job was re-split: GCC was used as a known-good reference compiler for most files, so each agent could hunt a *different* miscompiled file. A swarm is only as parallel as its task graph.

### 3. Massively parallel subagents

At the far end, a single orchestrator spawns *many* short-lived subagents at once. Moonshot AI's **Kimi K2.5** (January 2026) shipped an *Agent Swarm* mode in which the model itself decides how to split a task and launches up to 100 subagents in parallel, across up to about 1,500 tool calls. In Moonshot's wide-search tests this needed 3–4.5× fewer *critical steps* (the longest chain of sequential steps) than a single agent: a benchmark result, not a guarantee.

The interesting part is that the orchestration is **trained, not prompted**. Moonshot used *parallel-agent reinforcement learning* (PARL) to teach the model when to spawn, how to divide work and how to merge results. One failure mode they describe is *serial collapse*: an orchestrator that has the option to parallelise but does everything itself, one step at a time. That is also why they measured latency by the **critical path** through the work rather than by total steps: it is the right metric for any parallel system. [Chapter 20](./20_training_agentic_models.md) covers how this kind of training works.

## Try it: the swarm simulator

38 tasks with dependencies sit on a shared board. Workers claim any unblocked task, with no central scheduler. The orange path is the critical path, which sets a hard ceiling on speed-up.

<swarm-simulator id="lab"></swarm-simulator>

Things to try:

- **Scale from 1 to 16 workers.** Where does the speed-up curve flatten, and why there?
- **Turn off atomic claims.** Workers race for the same tasks. How many ticks are wasted on duplicates?
- **Turn on crashes with leases off.** A crashed worker's task stays claimed forever. Now turn leases on.
- **Turn on board contention.** Claiming slows as the swarm grows. Does adding workers still help?

## How swarms fail

Swarms inherit every orchestration failure from [Chapter 10](./10_orchestration_engineering.md) and add some of their own:

| Failure | What happens | Defence |
|---|---|---|
| **Duplicate work** | Two agents claim the same task | Atomic claims: lock files, compare-and-set, `SELECT … FOR UPDATE SKIP LOCKED` |
| **Zombie tasks** | An agent dies holding a claim; the task never finishes | Leases with heartbeats and expiry |
| **Clobbering** | Agents overwrite each other's files | **Git worktree isolation**: each agent gets its own checkout or sandbox, and merges through git |
| **Hot spots** | Everyone needs the same giant task, so parallelism collapses | Split it; use an oracle or reference to let agents work on different pieces |
| **Correlated errors** | Agents on the same model share the same blind spots, so their agreement means little | Diversity of models, prompts and tools; verification by tests, not by votes |
| **Herding** | Agents converge on the first confident claim | Independent first drafts before agents see each other's work |
| **Message storms** | All-to-all messaging grows with the square of team size | Communicate through the board; reserve direct messages for exceptions |
| **Runaway spawning** | Agents spawn agents until the budget is gone | Depth limits, concurrency caps, per-task budgets |

> **Warning**: **consensus is not correctness.** Five copies of the same model agreeing is closer to one opinion asked five times than to five independent opinions. Use agreement as a weak signal, and rely on external verification (tests, checkers, sources) for anything that matters.

## When not to use a swarm

Parallel agents make independent decisions, and every action carries implicit decisions. Cognition's 2025 essay *Don't Build Multi-Agents* gave the canonical example: ask two subagents to build a Flappy Bird clone, one for the background and one for the bird, and you may get a Super Mario-style background and a bird that looks nothing like it. Each subagent did its job; the pieces just don't fit.

So swarms suit work where pieces are **genuinely independent and verifiable**: many files to migrate, many tests to write, many sources to read, many bugs to triage. They suit poorly work that needs **shared, evolving context**: a single coherent design, a tightly coupled code change, a piece of writing with one voice. For those, use one agent (perhaps with subagents for read-only exploration) and good context engineering.

## A swarm design checklist

- **A durable shared board**: tasks with status, owner, dependencies and lease expiry. A database table, a directory of files or a git repo all work.
- **Atomic claiming, leases and heartbeats**, so no duplicates and no zombies.
- **Isolation**: one worktree, container or sandbox per agent.
- **A fast, trustworthy verifier**: tests, type checks and reference outputs. It is the swarm's ground truth and the main defence against correlated errors.
- **Small tasks**: roughly one agent session each, with clear done-criteria.
- **Limits**: maximum agents, spawn depth and budget, enforced in code.
- **A human-readable progress file and an audit trail**: the board's history should tell you who did what, and why.

## Key takeaways

- A swarm is many agents with little central control, coordinating through a shared environment (stigmergy).
- "Swarm" covers three different designs: **handoff swarms** (routing, sequential), **peer teams on a shared board** (parallel, self-organising) and **massively parallel subagents** directed by a trained orchestrator.
- The critical path caps every swarm's speed-up, and a single hot task can collapse parallelism entirely.
- Swarms need distributed-systems hygiene (atomic claims, leases, isolation, limits) and, above all, a strong verifier.
- Use swarms for independent, verifiable work; use one well-engineered agent for tightly coupled work.

## What's Next

So far, every agent has lived inside one system that we built. What happens when agents from different vendors, frameworks and organisations need to work together? Next: the protocols that let them.

**Next: [Chapter 12 — Agent Interoperability →](./12_agent_interoperability.md)**

---

[← Previous: Chapter 10 — Orchestration Engineering](./10_orchestration_engineering.md) · [Next: Chapter 12 — Agent Interoperability →](./12_agent_interoperability.md)

*Last updated: December 2026*
