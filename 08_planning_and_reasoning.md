[← Back to Table of Contents](./README.md)

# Chapter 8 — Planning & Reasoning

An agent with tools can act. What makes it *useful* is choosing the right actions in the right order: breaking a goal into steps, noticing when a step failed, and changing course. That is **planning**, and the thinking that makes those choices good is **reasoning**.

In 2022–2023, reasoning was something you coaxed out of a model with prompts: "think step by step", reason–act templates, search over thoughts. Since late 2024, **reasoning models** do much of this internally. The prompting tricks became training targets, and the engineering moved into the harness. Today's craft is managing plans as visible artifacts, verifying results against reality, replanning when the world disagrees, and spending thinking where it matters.

## From prompting tricks to reasoning models

<div class="diagram">
<div class="diagram-title">How reasoning moved inside the model</div>
<div class="timeline">
  <div class="timeline-item">
    <div class="timeline-year">2022</div>
    <div class="timeline-title">Chain-of-thought and ReAct</div>
    <div class="timeline-desc">Showing worked examples ("let's think step by step") improves multi-step answers. Self-consistency samples several chains and votes. ReAct interleaves reasoning with tool calls.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2023</div>
    <div class="timeline-title">Search, reflection and planning</div>
    <div class="timeline-desc">Tree of Thoughts explores branches. Reflexion learns from failures in words. ReWOO, Plan-and-Solve and LLMCompiler plan before acting. All are scaffolding around models that don't plan well on their own.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2024</div>
    <div class="timeline-title">Reasoning models</div>
    <div class="timeline-desc">OpenAI's o1 (September) is trained with reinforcement learning to think at length before answering. Test-time compute becomes a second scaling axis.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2025–26</div>
    <div class="timeline-title">Reasoning becomes the default</div>
    <div class="timeline-desc">DeepSeek-R1 (January 2025) shows the recipe openly. Frontier models think between tool calls, decide how much to think, and are trained on agentic tasks. Scaffolding shifts to plans, verification and effort control.</div>
  </div>
</div>
</div>

> **Key idea**: the old techniques are still the vocabulary of agent design, and their ideas live on inside reasoning models and harnesses. But with a modern model you rarely implement them as prompt templates. You implement them as *harness patterns*.

## Reasoning models

A **reasoning model** produces a stream of private reasoning tokens (**extended thinking**) before its visible answer or tool call. It was trained, largely with reinforcement learning on verifiable tasks (Chapter 20), to use that thinking to plan, check its work and backtrack.

- **Test-time compute.** Thinking longer, sampling more, or searching more at inference time buys accuracy on hard problems. It is a second way to scale alongside model size, and it costs tokens and latency.
- **Effort and thinking budgets.** Model APIs expose a knob for how hard to think: an effort level (low, medium, high and so on), a token budget, or an *adaptive* mode where the model decides per request. Low effort suits routine steps. High effort pays off for planning, debugging and hard judgement calls.
- **Interleaved thinking.** Agentic models think *between* tool calls: read the result, reason about it, then choose the next action. That is ReAct, done natively. For it to work, the harness must send the model's thinking back unchanged with the tool results (Chapter 4).

What changes in your prompts:

| With older models | With reasoning models |
|---|---|
| "Think step by step" | Unnecessary: the model already does. Describe the goal and the constraints. |
| Worked examples of reasoning | Examples of the *output* you want, not of how to think |
| Detailed procedures for every case | High-level guidance, plus the few rules the model gets wrong without them |
| A template like "Thought: … Action: …" | Native tool calls with interleaved thinking |
| Ask for the reasoning in the answer | Keep the answer clean; the reasoning stays in thinking blocks |

> **Warning**: more thinking is not always better. On easy steps it adds cost and latency for nothing, and on some tasks models talk themselves out of a correct first answer. Measure accuracy *and* cost at different effort levels on your own evals (Chapter 18).

## The classic techniques

These papers named the ideas you will meet in every agent framework. Know what each one does and where its idea lives today.

| Technique | Paper | The idea | Where it lives in 2026 |
|---|---|---|---|
| **Chain-of-thought (CoT)** | [Wei et al., 2022](https://arxiv.org/abs/2201.11903) | Reason in steps before answering | Built into reasoning models |
| **Self-consistency** | [Wang et al., 2022](https://arxiv.org/abs/2203.11171) | Sample several chains, take the majority answer | Best-of-n sampling, parallel attempts with a verifier |
| **ReAct** | [Yao et al., 2022](https://arxiv.org/abs/2210.03629) | Interleave thought, action and observation | The agent loop itself, with interleaved thinking |
| **Tree of Thoughts (ToT)** | [Yao et al., 2023](https://arxiv.org/abs/2305.10601) | Explore branches, evaluate, backtrack | Inside the model's thinking; explicit search is rare |
| **LATS** | [Zhou et al., 2023](https://arxiv.org/abs/2310.04406) | Monte Carlo tree search over agent actions | Research and specialised settings |
| **Reflexion** | [Shinn et al., 2023](https://arxiv.org/abs/2303.11366) | After a failure, write a lesson and retry with it | Retry with verifier feedback; lessons in memory files |
| **Self-Refine** | [Madaan et al., 2023](https://arxiv.org/abs/2303.17651) | Critique your own output and revise it | Review steps, ideally grounded in tests or tools |
| **ReWOO** | [Xu et al., 2023](https://arxiv.org/abs/2305.18323) | Plan all tool calls up front, then execute | Plan-and-execute workflows |
| **LLMCompiler** | [Kim et al., 2023](https://arxiv.org/abs/2312.04511) | Plan tool calls as a dependency graph; run independent ones in parallel | Parallel tool calls, DAG orchestrators (Chapter 15) |

## Planning patterns for agents

Four shapes cover almost every agent you will build:

<div class="diagram">
<div class="diagram-title">Four ways to plan</div>
<div class="diagram-grid cols-2">
  <div class="diagram-card accent">
    <div class="card-icon">🔁</div>
    <div class="card-title">Interleaved (ReAct)</div>
    <div class="card-desc">Decide one step at a time, reacting to each result. Most adaptive; the default loop. Can wander on long tasks without a visible plan.</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">📋</div>
    <div class="card-title">Plan-and-execute</div>
    <div class="card-desc">Write a plan first, then work through it, replanning when a step fails. Keeps long tasks on track; a strong model can plan while cheaper ones execute.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🕸️</div>
    <div class="card-title">Graph plan (ReWOO / LLMCompiler)</div>
    <div class="card-desc">Plan the steps as a dependency graph and run independent ones in parallel. Fast and cheap when the steps are predictable in advance.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🌳</div>
    <div class="card-title">Search (ToT / LATS / best-of-n)</div>
    <div class="card-desc">Try several approaches, evaluate them, keep the best. Expensive; worth it when a reliable verifier exists and one attempt often fails.</div>
  </div>
</div>
</div>

### Interleaved: one step at a time

Here is a ReAct trace from a coding agent. With a reasoning model, the "thoughts" are thinking blocks and the actions are native tool calls:

<div class="diagram">
<div class="diagram-title">An interleaved trace</div>
<div class="flow">
  <div class="flow-node accent wide">💭 Think: "The bug report says dates are off by one. Find where dates are parsed."</div>
  <div class="flow-arrow"></div>
  <div class="flow-node green wide">⚡ Act: <code>grep("parse_date", "src/")</code></div>
  <div class="flow-arrow"></div>
  <div class="flow-node blue wide">👀 Observe: 2 matches, in <code>src/dates.py</code> and <code>src/api.py</code></div>
  <div class="flow-arrow"></div>
  <div class="flow-node accent wide">💭 Think: "Reproduce it before changing anything."</div>
  <div class="flow-arrow"></div>
  <div class="flow-node green wide">⚡ Act: <code>run("pytest tests/test_dates.py")</code></div>
  <div class="flow-arrow"></div>
  <div class="flow-node blue wide">👀 Observe: 1 failure, a timezone conversion</div>
  <div class="flow-arrow"></div>
  <div class="flow-label">… fix, re-run the tests …</div>
  <div class="flow-node orange wide">✅ Answer: what changed, and the passing test run</div>
</div>
</div>

### Plan-and-execute: think first, then work

<div class="diagram">
<div class="diagram-title">Plan, execute, check, replan</div>
<div class="cycle">
  <div class="cycle-step blue">📋 Plan</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">▶️ Execute next step</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">🔍 Check the result</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step orange">🔄 Replan if needed</div>
</div>
</div>

The plan is a hypothesis. **Replanning** after each step, or at least after each failure, is what separates a plan-and-execute agent from a script. A plan that can't change is just a brittle workflow.

Graph plans take this further. When the planner writes the steps as a dependency graph, independent steps can run at the same time. Chapter 15 builds a complete orchestrator of this kind, with plan validation, parallel workers and failure handling.

## Plans as artifacts

The most effective planning technique in today's agents is also the simplest: make the plan **visible and editable**.

**Todo-list planning.** The agent keeps an explicit checklist and updates it as it works. Coding agents ship this as a built-in tool. It keeps long tasks on track, survives compaction when it is stored outside the context, and shows the user what is happening. Here is a version that plugs into Chapter 4's loop:

```python
TODO_TOOL = {
    "name": "todo_write",
    "description": (
        "Create or update your task list. Send the WHOLE list every time. Use it for any "
        "task with 3 or more steps: plan first, mark exactly one item in_progress while "
        "you work on it, mark it completed as soon as it is done, and add items you discover."
    ),
    "input_schema": {
        "type": "object",
        "properties": {"todos": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "One concrete step"},
                "status": {"type": "string", "enum": ["pending", "in_progress", "completed"]},
            },
            "required": ["content", "status"], "additionalProperties": False,
        }}},
        "required": ["todos"], "additionalProperties": False,
    },
}
MARKS = {"pending": "[ ]", "in_progress": "[~]", "completed": "[x]"}
plan: list[dict] = []  # the current list; show it to the user whenever it changes


def todo_write(todos: list[dict]) -> str:
    active = [t["content"] for t in todos if t["status"] == "in_progress"]
    if len(active) > 1:
        raise ValueError(f"Only one item can be in_progress; you marked {len(active)}: {active}")
    plan[:] = todos
    done = sum(t["status"] == "completed" for t in todos)
    lines = [f"{MARKS[t['status']]} {t['content']}" for t in todos]
    return f"Plan updated ({done}/{len(todos)} done):\n" + "\n".join(lines)
```

Each update returns the whole list, so the plan is fresh in the model's context. The one-item-in-progress rule nudges the agent to finish one thing before starting another. Store `plan` outside the context window too, so it survives compaction.

**Plan mode.** For risky or ambiguous work, split the task into two phases. In the first, the agent can only read: it investigates and proposes a plan. A human reviews and edits the plan. Only then does the agent get write access. Coding agents offer this as a mode. It is cheap insurance: a five-minute review of a plan prevents an hour of confident work in the wrong direction.

**Spec-driven development.** For larger features, the plan grows into a document chain: a *specification* (what and why), a *technical plan* (how), a *task list*, and then code. Each artifact is reviewed before the next is written, and the spec stays as the durable source of truth for later changes. Amazon's Kiro (July 2025) and GitHub's open-source Spec Kit (September 2025) popularised this workflow.

> **Rule of thumb**: the longer and more expensive a task, the more its plan should be written down where both the agent and a human can see it.

## Verification: the other half of planning

A plan is only as good as the agent's ability to tell whether each step worked. Research is clear on this. *Large Language Models Cannot Self-Correct Reasoning Yet* (Huang et al., 2023) found that asking a model to review its own answer, without new information, often doesn't help and sometimes makes things worse. Self-correction works when it is driven by **external feedback**: a failing test, a compiler error, a tool result that contradicts the plan.

That makes the **verifier** one of the most valuable components you can give an agent:

| Verifier | Checks | Strength |
|---|---|---|
| Unit and integration tests | Behaviour | Exact, cheap to rerun |
| Type checker, linter, compiler | Structure | Instant, catches whole classes of errors |
| Schema validation | Output format | Exact |
| Running the thing (a script, a browser, a query) | Real-world effect | Close to ground truth |
| A second model as judge, with a rubric | Quality, tone, completeness | Flexible, but noisy; calibrate it (Chapter 18) |
| A human | Anything | Best judgement, but slowest and most expensive |

The pattern that ties planning and verification together is a generate-and-verify loop, Reflexion with real feedback:

```python
def solve_with_verifier(task: str, attempt, verify, max_attempts: int = 3):
    """Generate, check with an external verifier, and retry with the failure as feedback."""
    feedback = ""
    for n in range(1, max_attempts + 1):
        candidate = attempt(task, feedback)      # e.g. run_agent(...) from Chapter 4
        ok, report = verify(candidate)           # tests, a linter, a schema, or a judge
        if ok:
            return candidate
        feedback = f"Attempt {n} failed verification:\n{report}\nFix these problems."
    raise RuntimeError(f"No verified result after {max_attempts} attempts. Last report:\n{report}")
```

With a verifier, more attempts reliably mean more success. That is why coding agents improved fastest: code comes with tests. When your domain has no natural verifier, building one is often the highest-leverage work you can do.

## Spending thinking where it matters

Not every step deserves the same effort. A common allocation:

| Step | Effort | Why |
|---|---|---|
| Understanding the task and planning | High | Mistakes here are inherited by every later step |
| Routine tool calls (read, list, search) | Low | The next action is usually obvious |
| Interpreting surprising results, debugging | High | This is where agents go wrong |
| Writing the final answer or code change | Medium to high | Quality matters, the context is already gathered |
| Checking against a verifier | None | Run the check; don't reason about it |

Multi-model systems use the same idea at a larger scale: a strong model plans and reviews, and faster, cheaper models execute well-specified steps (Chapter 10).

## When planning goes wrong

| Failure | What it looks like | Fix |
|---|---|---|
| **Premature victory** | "Done!" with failing tests or half the requirements missed | A verifier that must pass, and a done-check against the original task |
| **Stale plan** | Following step 4 after step 2 revealed the plan is wrong | Replan after every failure or surprise |
| **Wandering** | Lots of activity, no progress, often after compaction | A written todo list, progress notes, a step budget |
| **Loops** | Repeating the same failing action | Detect repeated calls; require a new approach after N failures |
| **Over-planning** | A 20-step plan for a 2-step task | Plan in proportion to the task; let easy tasks go straight to acting |
| **Overthinking** | High effort and long latency on trivial steps | Effort per step type; adaptive thinking |

## Key takeaways

- Reasoning models moved chain-of-thought, reflection and search *inside* the model. The harness's job is now plans, verification, replanning and effort control.
- Don't prompt reasoning models to "think step by step". Give them goals, constraints and output examples. Send thinking back unchanged with tool results.
- Know the four planning shapes: interleaved (ReAct), plan-and-execute, graph plans, and search. Most agents combine the first two.
- Make plans visible artifacts: todo lists, plan mode for risky work, specs for large features.
- Self-correction needs external feedback. A good verifier is worth more than a clever prompt.
- Spend effort on planning and debugging, not on routine calls.

## What's Next

You now have all the parts of a strong single agent: the loop, context, tools, memory and planning. Next we look at what happens when one agent isn't enough: multi-agent systems, sub-agents, and how agents divide work.

**Next: [Chapter 9 — Multi-Agent Systems →](./09_multi_agent_systems.md)**

---

[← Previous: Chapter 7 — Memory Systems](./07_memory_systems.md) · [Next: Chapter 9 — Multi-Agent Systems →](./09_multi_agent_systems.md)

*Last updated: December 2026*
