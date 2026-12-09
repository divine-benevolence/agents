[← Back to Table of Contents](./README.md)

# Chapter 10 — Orchestration Engineering

Once a system has more than one agent, the hardest problems are no longer about prompts. They are about **coordination**: who does what, in what order, with which inputs, how results are combined, and what happens when something fails halfway through. This is *orchestration*, and it is where most multi-agent systems succeed or fail.

A 2025 study of failed multi-agent runs (the MAST taxonomy, from UC Berkeley researchers) sorted the failures into three groups: poor specification and system design, misalignment between agents, and weak verification and termination. Very few were "the model wasn't smart enough". Nearly all were engineering.

This chapter is about that engineering. [Chapter 9](./09_multi_agent_systems.md) introduced the architectures; here we cover the machinery that makes them work.

## Two ways to orchestrate

Every orchestrator answers the same question: *what happens next?* The difference is who answers it.

<div class="diagram">
<div class="diagram-title">Deterministic vs. agentic orchestration</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">Deterministic: code decides</div>
    <ul>
      <li>The flow is a graph or workflow you write</li>
      <li>LLM calls fill in steps; they don't choose them</li>
      <li>Predictable, testable, cheap to run</li>
      <li>Breaks when the task doesn't fit the graph</li>
      <li>Examples: pipelines, LangGraph graphs, workflow engines</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">Agentic: a model decides</div>
    <ul>
      <li>A lead agent plans, delegates and re-plans</li>
      <li>The flow adapts to what workers find</li>
      <li>Handles open-ended, unpredictable tasks</li>
      <li>Harder to test; can loop, stall or overspend</li>
      <li>Examples: research leads, Magentic-One, agent teams</li>
    </ul>
  </div>
</div>
</div>

Most production systems are **hybrids**. A deterministic shell, with fixed stages, budgets, timeouts and approval gates, wraps agentic parts that make decisions within a stage. A useful middle ground is **orchestration-as-code**: the model writes the plan as a program or a task graph, and an ordinary runtime executes it. The LLMCompiler work (2023) did this for tool calls, with a planner emitting a graph of calls that an executor runs in parallel. Coding agents that write a script which calls other agents are the same idea.

> **Rule of thumb**: let code own the things that must always happen (budgets, retries, approvals, saving state) and let the model own the things that depend on judgement (how to split the task, when to re-plan, how to resolve conflicting results).

## Step 1: decompose into a task graph

Orchestration starts with decomposition: turning a goal into tasks with **dependencies**. Draw it as a directed acyclic graph (DAG): each node is a task, and each edge says "this must finish before that can start".

<div class="diagram">
<div class="diagram-title">A research task as a graph</div>
<div class="flow">
  <div class="flow-node accent">🎯 Plan the report</div>
  <div class="flow-arrow"></div>
  <div class="flow-h">
    <div class="flow-node blue">🔎 Market size</div>
    <div class="flow-node blue">🔎 Competitors</div>
    <div class="flow-node blue">🔎 Regulation</div>
    <div class="flow-node blue">🔎 Customer reviews</div>
  </div>
  <div class="flow-arrow"></div>
  <div class="flow-h">
    <div class="flow-node purple">📊 Compare competitors <small>needs: competitors, reviews</small></div>
    <div class="flow-node purple">⚖️ Risk summary <small>needs: regulation</small></div>
  </div>
  <div class="flow-arrow"></div>
  <div class="flow-node green">📝 Write the report <small>needs: everything</small></div>
</div>
</div>

Two numbers describe any graph:

- **Total work**: the time all tasks would take run one after another.
- **Critical path**: the longest chain of dependent tasks. No amount of parallelism makes the job finish faster than this.

The best possible speed-up is therefore **total work ÷ critical path**. If a job has 180 minutes of work but a 40-minute critical path, it cannot finish in under 40 minutes, so no more than about 4.5× faster, however many agents you add. Past that point extra agents sit idle while still costing money. The [swarm simulator](./11_agent_swarms.md#lab) lets you watch this happen.

> **Key idea**: to make a multi-agent system faster, shorten the critical path (split long tasks, remove false dependencies) before adding agents.

### Effort scaling: size the graph to the task

A common failure is using a sledgehammer on a nail: ten subagents for a question one search could answer. Anthropic's multi-agent research system wrote rough scaling rules into its lead agent's prompt:

| Task | Agents | Tool calls |
|---|---|---|
| Simple fact-finding | 1 | 3–10 |
| Direct comparison | 2–4 subagents | 10–15 each |
| Complex research | 10+ subagents, with clearly divided responsibilities | as needed |

Writing the scaling rule down, instead of hoping the model infers it, stopped the lead from over-investing in simple queries.

## Step 2: delegate with a real brief

A subagent starts with an empty context. It knows nothing about the user, the plan or what the other workers are doing, except what you put in its **delegation brief**. Short, vague briefs are the most common cause of duplicated work and wasted tokens. In early versions of Anthropic's system, a lead told one subagent to research "the semiconductor shortage". The subagent studied the 2021 automotive chip crisis, while two others duplicated each other's work on 2025 supply chains.

Every brief should have four parts: an **objective**, an **output format**, **guidance on tools and sources**, and **clear boundaries**.

```markdown
## Objective
Find the three largest competitors to Acme in the EU market for industrial
sensors, by 2025 revenue. This feeds a section comparing their pricing models.

## Output format
JSON list: [{name, hq_country, revenue_2025_eur, pricing_model, sources: [url]}]
Return at most 400 words of notes after the JSON.

## Tools and sources
Prefer annual reports and regulatory filings over news articles.
Use web_search, then web_fetch on the most promising 5–8 results.

## Boundaries
EU market only. Don't research Acme itself; another agent is doing that.
Stop after about 15 tool calls. If revenue isn't public, say so; don't estimate.
```

> **Tip**: ask workers to return *structured* results with sources. Structured output makes the fan-in step (aggregation) far easier and lets you check provenance.

## Step 3: fan out, fan in

**Fan-out** sends independent tasks to workers in parallel. **Fan-in** waits for them and combines the results. When the same operation runs over many items (summarise each of 200 documents, review each of 40 files), it is called **map-reduce**.

Fan-out is where most of the engineering hides: concurrency limits, timeouts, retries and partial failure. Here is a framework-neutral version. `run_worker` stands for whatever runs one agent on one brief and returns its result:

```python
import asyncio

MAX_PARALLEL = 5          # concurrency limit: protects rate limits and your budget
TIMEOUT_S = 300           # a straggler must not hold up the whole fan-in
RETRIES = 2

async def run_one(brief: dict, gate: asyncio.Semaphore) -> dict:
    async with gate:                                   # at most MAX_PARALLEL at once
        for attempt in range(RETRIES + 1):
            try:
                result = await asyncio.wait_for(run_worker(brief), TIMEOUT_S)
                return {"task": brief["id"], "ok": True, "result": result}
            except Exception as err:                   # includes asyncio.TimeoutError
                if attempt == RETRIES:
                    return {"task": brief["id"], "ok": False, "error": repr(err)}
                await asyncio.sleep(2 ** attempt)      # back off before retrying

async def fan_out(briefs: list[dict]) -> list[dict]:
    gate = asyncio.Semaphore(MAX_PARALLEL)
    # One failed worker becomes a failed result, not a crashed run (failure isolation).
    return await asyncio.gather(*(run_one(b, gate) for b in briefs))
```

The lead then sees every result, including the failures, and decides what to do: retry with a better brief, re-plan around the gap, or report it honestly.

### Aggregating results

Fan-in is not just concatenation. Choose a strategy that fits the task:

| Strategy | Use when | Watch out for |
|---|---|---|
| **Concatenate** | Results are independent sections | Repetition and inconsistent style |
| **Synthesise** | A lead writes one answer from many notes | The lead drops details it didn't ask for |
| **Vote or rank** | Several workers attempted the *same* task | Same-model workers share blind spots |
| **Merge with conflict resolution** | Workers report overlapping facts | Conflicts must be noticed, not averaged away |

When workers disagree, don't let the synthesiser quietly pick one. Make conflicts explicit: prefer the claim with stronger sources, ask a judge agent to adjudicate, or flag it for a human.

## Step 4: shared state, claiming and leases

Orchestrator-workers keeps all state in the lead. Larger systems, such as peer teams, swarms and long-running pipelines, keep it in a **shared task list** instead: a table, a file or a queue that every agent reads and writes. That introduces the classic problems of distributed systems.

**Work claiming must be atomic.** If two idle agents read the list at the same moment, both see task 7 as open, and both do it. Claiming must be a single atomic operation: a database update, a compare-and-set, or a lock file that only one agent can create.

**Claims need leases.** If an agent crashes after claiming a task, a plain lock means the task stays claimed forever. A **lease** is a claim with an expiry time. The worker renews it with a heartbeat while it works, and if it stops renewing, the task becomes claimable again.

Here is an atomic claim with a lease in PostgreSQL. Many agents can poll this at once:

```sql
-- Claim one ready task: open (or with an expired lease), and all dependencies done.
UPDATE tasks
SET    status = 'claimed', owner = $1, lease_until = now() + interval '10 minutes'
WHERE  id = (
  SELECT t.id FROM tasks t
  WHERE (t.status = 'open' OR (t.status = 'claimed' AND t.lease_until < now()))
    AND NOT EXISTS (
      SELECT 1 FROM task_deps d JOIN tasks p ON p.id = d.depends_on
      WHERE d.task_id = t.id AND p.status <> 'done')
  ORDER BY t.priority DESC
  LIMIT 1
  FOR UPDATE SKIP LOCKED          -- agents skip rows another agent is claiming
)
RETURNING id, brief;
```

**Make tasks idempotent.** Leases mean a task can occasionally run twice: a worker that was merely slow, not dead, may finish after its lease expired and someone else took over. Design for it. Write results keyed by task ID so a second write is harmless, check before you create ("does this branch or ticket already exist?"), and pass idempotency keys to external APIs that support them.

**Respect limits with backpressure.** Ten agents each making ten parallel calls will hit provider rate limits (HTTP 429) quickly. Cap concurrency at the orchestrator, honour `retry-after` headers, and let the queue grow instead of hammering the API. A bounded queue that makes producers wait is called **backpressure**.

> **Warning**: agents that can spawn agents need hard limits: maximum depth, maximum concurrent agents, and a token or dollar budget per task. Without them a confused agent can fan out recursively until the budget is gone (*runaway spawning*).

## Step 5: keep the lead on track

An agentic lead can lose the plot: it loops on the same sub-task, forgets what it has already learned, or keeps delegating without making progress. Microsoft's **Magentic-One** (2024) addresses this with two explicit *ledgers* that the orchestrator keeps updating:

<div class="diagram">
<div class="diagram-title">Magentic-One's two loops</div>
<div class="diagram-grid cols-2">
  <div class="diagram-card blue">
    <div class="card-icon">📒</div>
    <div class="card-title">Outer loop: task ledger</div>
    <div class="card-desc">Given facts, facts to look up, facts to derive, educated guesses, and the current plan. Rewritten when the team is stuck.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">📈</div>
    <div class="card-title">Inner loop: progress ledger</div>
    <div class="card-desc">Asked every step: Is the task done? Are we looping? Are we making progress? Who acts next, with what instruction?</div>
  </div>
</div>
</div>

If the progress ledger reports no progress for a few steps in a row, a **stall counter** trips, and the orchestrator returns to the outer loop: it updates the facts, writes a new plan and resets. This *stall detection* is simple to add to any lead agent and catches a large share of runaway loops.

You can borrow the idea without the framework. After each round of delegation, have the lead fill in a short structured self-check before it acts:

```json
{
  "task_complete": false,
  "looping": false,
  "progress_since_last_check": "Found revenue for 2 of 3 competitors",
  "next_agent": "researcher",
  "next_instruction": "Find 2025 revenue for SensorCo GmbH; check the Bundesanzeiger filing",
  "stall_count": 0
}
```

Your code, not the model, increments `stall_count` when progress is empty, and forces a re-plan or stops the run when it passes a threshold.

## Step 6: design for failure

In a single agent, a failure is one bad step. In a multi-agent system, failures **cascade**: one worker's hallucinated fact becomes another's input, then the lead's conclusion. Defences, in rough order of value:

- **Validate at boundaries.** Check worker outputs before they are used: does the schema validate, are there sources, do the numbers add up? A cheap verifier at each hand-off stops errors before they spread.
- **Isolate failures.** One failed worker should produce a failed *result*, not a crashed run (the `gather` above does this).
- **Time out stragglers.** The slowest worker sets the fan-in time. Cap it, and consider *speculative execution*: start a backup copy of a slow task and take whichever finishes first. MapReduce did this for straggling machines.
- **Checkpoint and resume.** Long runs will be interrupted. Persist the plan, the task list and each completed result, so a restart resumes instead of starting over. Durable-execution engines (Temporal, Restate, DBOS) and framework checkpointers (such as LangGraph's) do this for you. Anthropic's research system resumes from where an error occurred instead of restarting, because restarts were both costly and frustrating for users.
- **Compensate side effects.** If step 3 of a booking flow fails after steps 1 and 2 have charged a card and reserved a seat, retrying isn't enough; you must undo. A **saga** pairs every action with a compensating action (refund, release, delete) and runs them in reverse when a later step fails.
- **Don't break running agents.** Agents run for minutes or hours, so a deploy can catch them mid-task. Anthropic uses *rainbow deployments*, shifting traffic gradually from old to new versions while both keep running, so in-flight agents finish on the code they started on.

## Step 7: make it observable

You cannot debug a multi-agent system by reading the final answer. You need to see who did what:

- **One trace per task**, with a span per agent and per tool call, all sharing a trace ID. The OpenTelemetry GenAI semantic conventions define standard attribute names for model calls and agent steps, and most agent frameworks can emit them.
- **Metrics that matter for orchestration**: tokens and cost per completed task, achieved parallelism compared with the critical-path ceiling, retries, stalls and timeouts per run, and the share of worker results the lead actually used.
- **Decision logs**, not just message logs: why the lead split the task this way, why it re-planned, and what it did with a conflict.

## Choosing your orchestration

| If your task… | Prefer |
|---|---|
| Has stable, known steps | Deterministic workflow; LLM calls inside the steps |
| Splits into independent pieces that need judgement to define | Agentic lead with orchestrator-workers |
| Is a large backlog of similar tasks | Shared task list with claiming and leases (peer team) |
| Runs for hours or across sessions | Any of the above, plus checkpoints and durable execution |
| Has irreversible side effects | Deterministic gates, approvals and sagas around agentic parts |

Want to compare the costs? The [orchestration playground](./09_multi_agent_systems.md#lab) runs the same task through seven topologies, and the [architecture picker](./16_agentic_design_patterns.md#lab) suggests a design from a few questions about your task.

## Key takeaways

- Most multi-agent failures are orchestration failures: bad specs, misaligned agents, missing verification.
- Decompose into a task graph. The **critical path** caps your speed-up, so shorten it before you add agents.
- Scale effort to the task, and write the scaling rule into the lead's prompt.
- A delegation brief needs an objective, an output format, tool guidance and boundaries.
- Shared task lists need atomic claims, leases, idempotent tasks and backpressure, just like any distributed system.
- Keep leads on track with ledgers and stall detection, and design for failure: validate at boundaries, isolate, time out, checkpoint, compensate.

## What's Next

Orchestrator-workers puts one lead in charge. What happens when you remove the lead and let dozens of agents self-organise around a shared board? That's the world of **agent swarms**.

**Next: [Chapter 11 — Agent Swarms →](./11_agent_swarms.md)**

---

[← Previous: Chapter 9 — Multi-Agent Systems](./09_multi_agent_systems.md) · [Next: Chapter 11 — Agent Swarms →](./11_agent_swarms.md)

*Last updated: December 2026*
