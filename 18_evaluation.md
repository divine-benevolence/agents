[← Back to Table of Contents](./README.md)

# Chapter 18 — Evaluating Agents

Every team building agents eventually hits the same wall. You change a prompt, swap a model or add a tool, and the agent *feels* better on the three examples you tried. Did it get better? Did something else break? Without evaluations you are steering by anecdote, and agents are especially good at producing convincing anecdotes.

**Evals** (your own tests for an AI system) are the single most important tool for improving agents. This chapter covers how to build them: what to grade, how to grade it, how to measure reliability rather than luck, and how to read public benchmarks without being misled.

## Why agents are hard to evaluate

Testing a function is easy: same input, same output, compare with the expected value. Agents break every part of that.

<div class="diagram">
<div class="diagram-title">What makes agent evaluation different</div>
<div class="diagram-grid cols-2">
  <div class="diagram-card blue">
    <div class="card-icon">🔀</div>
    <div class="card-title">Many valid paths</div>
    <div class="card-desc">Two runs can solve the same task with different tools in a different order. Grading the path punishes good alternatives.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🎲</div>
    <div class="card-title">Non-determinism</div>
    <div class="card-desc">The same agent passes on Monday and fails on Tuesday. One run tells you little; you need repeated trials.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🧱</div>
    <div class="card-title">Side effects and state</div>
    <div class="card-desc">The real output is often a changed world: files, database rows, a booked flight. You have to inspect state, not just text.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">⏳</div>
    <div class="card-title">Long, costly runs</div>
    <div class="card-desc">A single trial can take minutes and many model calls. Eval suites cost real money, so every task has to earn its place.</div>
  </div>
</div>
</div>

## Anatomy of an eval

A few terms used throughout this chapter:

- A **task** is one test case: an instruction plus a starting environment (a repository, a database, a simulated user), and a definition of success.
- A **trial** is one run of the agent on a task. Because agents are non-deterministic, you run several trials per task.
- The **transcript** (or *trajectory*) is everything that happened in a trial: messages, tool calls, results.
- The **outcome** is the final state: the answer given, the tests passing or not, the rows in the database.
- A **grader** scores a trial. A task can have several graders, combined into a score or a pass/fail.
- A **suite** is a set of tasks run together, such as a regression suite run on every change.

<div class="diagram">
<div class="diagram-title">One eval run</div>
<div class="flow">
  <div class="flow-node blue wide">📋 Task <small>instruction + fresh environment + success criteria</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node purple wide">🤖 Harness runs the agent k times <small>each trial isolated, transcript recorded</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-h">
    <div class="flow-node green">🧪 Code graders <small>tests, state checks</small></div>
    <div class="flow-node orange">⚖️ Model graders <small>rubric judges</small></div>
    <div class="flow-node pink">👤 Human review <small>samples, calibration</small></div>
  </div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node accent wide">📊 Metrics <small>pass rate, pass@k, pass^k, cost, latency</small></div>
</div>
</div>

## What to grade: outcome or trajectory?

<div class="diagram">
<div class="diagram-title">Two things you can grade</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">🎯 Outcome</div>
    <ul>
      <li>Did the tests pass? Is the refund in the database? Is the answer correct?</li>
      <li>Robust to the many valid ways of getting there</li>
      <li>Usually checkable by code</li>
      <li>Misses right answers reached unsafely or wastefully</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🧭 Trajectory</div>
    <ul>
      <li>Did it follow policy? Ask before deleting? Avoid forbidden tools?</li>
      <li>How many steps, tokens and minutes did it take?</li>
      <li>Catches unsafe or inefficient success</li>
      <li>Over-specified path checks punish good alternatives</li>
    </ul>
  </div>
</div>
</div>

> **Rule of thumb**: grade the **outcome** first, then add **trajectory** checks only for things you genuinely care about however the task is solved: safety rules, policy compliance and cost. Avoid checks like "must call `search` before `read_file`". A better agent will find a path you didn't think of, and your eval should reward it, not fail it.

## Three kinds of grader

| Grader | Examples | Strengths | Weaknesses |
|---|---|---|---|
| **Code-based** | Unit tests, exact match, database state checks, regex, static analysis, "was this tool called?" | Fast, cheap, objective, reproducible | Brittle to valid variations; can't judge quality or tone |
| **Model-based** | An LLM judge with a rubric, pairwise comparison, a jury of judges | Handles open-ended output: reports, explanations, conversations | Costs money; has biases; must be calibrated against humans |
| **Human** | Expert review, spot checks, labelling | The ground truth for subjective quality | Slow, expensive, inconsistent between reviewers |

Use the cheapest grader that measures what you care about. Prefer code wherever the outcome is checkable. Use model graders for what code can't judge. Use humans mainly to **calibrate** the model graders and to read failures.

### LLM-as-judge, done properly

A judge is a model call that reads a task, an answer and a criterion, and returns a verdict. Done carelessly, it produces confident numbers that mean nothing. A few practices make the difference:

- **One criterion per judgment**, phrased so the answer is yes or no: *"Every factual claim cites a source"*, not *"Rate the quality 1–10"*. Binary or low-cardinality scales are far more consistent than fine-grained ones.
- **Reasoning before the verdict**, so the judge commits to an explanation first.
- **Calibrate against human labels.** Label 50–100 examples yourself, run the judge on them, and measure agreement on passes and on failures separately. A judge that passes everything has perfect recall and no value.
- **Watch for known biases**: favouring the first of two options (*position bias*), favouring longer answers (*verbosity bias*), and favouring text written by the same model family (*self-preference*). For pairwise comparisons, run both orders and count only consistent wins.
- **Use a jury** of different judge models for high-stakes decisions; their errors are less correlated than one judge's.

Here is a minimal judge. It uses structured output so the verdict always parses, and reads the model from an environment variable:

```python
import json
import os

import anthropic

client = anthropic.AsyncAnthropic()
JUDGE_MODEL = os.environ["JUDGE_MODEL"]

VERDICT = {
    "type": "object",
    "properties": {"reasoning": {"type": "string"}, "passed": {"type": "boolean"}},
    "required": ["reasoning", "passed"],
    "additionalProperties": False,
}

RUBRIC = [
    "Every factual claim is supported by a cited source.",
    "The answer addresses every part of the question.",
    "The answer states uncertainty where the sources disagree or are missing.",
]


async def judge(question: str, answer: str, criterion: str) -> dict:
    response = await client.messages.create(
        model=JUDGE_MODEL,
        max_tokens=2000,
        system="You grade one criterion, strictly. Explain your reasoning briefly, then decide.",
        messages=[{"role": "user", "content":
                   f"<question>{question}</question>\n<answer>{answer}</answer>\n"
                   f"<criterion>{criterion}</criterion>"}],
        output_config={"format": {"type": "json_schema", "schema": VERDICT}},
    )
    return json.loads(next(b.text for b in response.content if b.type == "text"))


def agreement(judge_says: list[bool], human_says: list[bool]) -> dict:
    """Calibrate: how often does the judge agree with your labels, on passes and on failures?"""
    pairs = list(zip(judge_says, human_says))
    passes = [j for j, h in pairs if h]
    fails = [not j for j, h in pairs if not h]
    return {"on_human_passes": sum(passes) / max(len(passes), 1),
            "on_human_failures": sum(fails) / max(len(fails), 1)}
```

> **Tip**: when a judge and your labels disagree, read the case. Often the rubric was ambiguous, and fixing the wording improves both the judge *and* your own understanding of what "good" means.

## Reliability: pass@k and pass^k

Suppose an agent solves a task 75% of the time. Is that good? It depends on what you ask of repeated runs:

- **pass@k** is the chance that *at least one* of k attempts succeeds. It measures **capability**: can the agent do this at all? It suits settings where you can generate several attempts and verify them cheaply, such as candidate patches checked by a test suite.
- **pass^k** (read "pass hat k") is the chance that *all* k attempts succeed. It measures **reliability**: will it work *every* time? That is what a customer-facing agent needs. The τ-bench authors introduced it for exactly this reason.

If each trial independently succeeds with probability *p*, then pass@k = 1 − (1 − p)<sup>k</sup> and pass^k = p<sup>k</sup>. They split apart fast. At *p* = 0.8, pass@8 is about 99.9997%, and pass^8 is under 17%. **The same agent is excellent or unacceptable depending on which question you ask.**

In practice you estimate both from *n* trials of which *c* passed, using unbiased estimators (the pass@k one comes from OpenAI's 2021 Codex paper):

```python
from math import comb


def pass_at_k(n: int, c: int, k: int) -> float:
    """Chance that at least one of k trials passes, estimated from n trials with c passes."""
    if n - c < k:
        return 1.0
    return 1 - comb(n - c, k) / comb(n, k)


def pass_hat_k(n: int, c: int, k: int) -> float:
    """Chance that all k trials pass, estimated from n trials with c passes."""
    return comb(c, k) / comb(n, k)
```

Run at least as many trials as your largest k, and preferably more: with *n* = *k* the estimate is just "did all of them pass?", which is noisy.

## Try it: pass@k vs pass^k

Set the success rate of one run and the number of runs per task. Each row is a task; each cell is a run. Watch the two curves split as k grows, then switch on varied difficulty to see how real suites behave.

<eval-lab id="lab"></eval-lab>

**Things to try**

1. Set *p* to 90% and k to 10. pass@k is essentially 100%, but pass^k is about 35%. Would you ship a support agent that fails one customer in three?
2. Find the *p* you need for pass^10 to reach 90%. (It is about 99%.) Reliability at scale demands far more than "usually works".
3. Turn on **Tasks vary in difficulty**. Easy tasks pass every time and hard ones almost never, so retries help less than the average suggests. Real suites look like this, which is why you should report results per task, not just one overall number.

## Error analysis comes first

Before building elaborate metrics, **read transcripts**. It is the highest-leverage activity in agent development, and the most skipped.

1. Collect 50–100 trials that failed, or that a user complained about.
2. Read each one and write a short note on what went wrong *first*: the earliest mistake, not every downstream symptom.
3. Group the notes into failure modes ("searched with the wrong date range", "gave up after one tool error", "ignored the refund policy") and count them.
4. Fix the biggest bucket: a prompt change, a better tool description, a new tool, a guardrail.
5. Turn representative failures into eval tasks, so the fix stays fixed.

Error analysis also keeps your graders honest. If you read the transcripts of "failed" trials and find the agent was actually right, the grader is wrong, and every number it produced was wrong with it.

## Building an eval suite

- **Start small and real.** Twenty to fifty tasks drawn from real usage and real failures beat a thousand synthetic ones. You can grow the suite as you learn what matters.
- **Make tasks unambiguous.** Two domain experts should agree on whether an outcome passes. Write a reference solution; if no model *ever* passes a task, check the task before blaming the agent.
- **Include cases where the right move is not to act**: the agent should ask a clarifying question, refuse, or report that something is impossible. Suites with only "do the thing" tasks reward agents that always do something.
- **Isolate every trial.** Each trial gets a fresh environment: a clean checkout, a reset database, a new sandbox. Shared state between trials produces both false passes and false failures.
- **Track cost and latency** next to quality. A change that adds two points of accuracy and triples the token bill may not be a win.

Separate two kinds of suite:

| | Capability suite | Regression suite |
|---|---|---|
| **Purpose** | Hill-climb: find out what the agent can't do yet | Protect what already works |
| **Expected pass rate** | Low to medium, rising over time | Near 100% |
| **When it runs** | When you are trying to improve something | On every prompt, tool or model change |
| **Where tasks come from** | Hard real tasks, new use cases | Fixed failures, critical user journeys |

A simple harness ties it together. `setup` builds a fresh environment per trial, `check` is a code-based grader on the final state, and your agent is passed in as a function:

```python
import asyncio
from dataclasses import dataclass
from typing import Any, Callable


@dataclass
class Task:
    id: str
    prompt: str
    setup: Callable[[], Any]               # builds a fresh environment for one trial
    check: Callable[[Any, str], bool]      # code-based grader: inspects the final state


async def run_suite(tasks: list[Task], run_agent, n: int = 10, ks=(1, 3, 5), parallel: int = 8):
    gate = asyncio.Semaphore(parallel)

    async def trial(task: Task) -> bool:
        async with gate:
            env = task.setup()                        # never share state between trials
            answer = await run_agent(task.prompt, env)
            return task.check(env, answer)

    report = {}
    for task in tasks:
        passed = await asyncio.gather(*(trial(task) for _ in range(n)))
        c = sum(passed)
        report[task.id] = ({f"pass@{k}": pass_at_k(n, c, k) for k in ks}
                           | {f"pass^{k}": pass_hat_k(n, c, k) for k in ks})
    # Suite score: the mean over tasks of each metric.
    metrics = next(iter(report.values())).keys()
    report["suite"] = {m: sum(r[m] for r in report.values()) / len(tasks) for m in metrics}
    return report
```

The cycle of eval-driven development then looks like this:

<div class="diagram">
<div class="diagram-title">Eval-driven development</div>
<div class="cycle">
  <div class="cycle-step blue">Read failures</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">Add eval tasks</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step orange">Change prompt, tools or model</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">Run the suites</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step accent">Compare, ship or revert</div>
</div>
</div>

## Multi-turn agents and simulated users

Conversational agents can't be tested with one input. The τ-bench approach, now widely copied, uses a **simulated user**: a model playing a customer with a hidden goal and a persona ("You want to change your flight to Friday, but only if it costs under $100; you are impatient"). The agent must serve the user while following a domain policy, and is graded on the **final database state**, not on how polite the conversation sounded.

Simulators need checking too. A simulated user can drift from its goal, reveal information too early, or give up unrealistically. Read a sample of conversations, as you would with any grader.

## Evaluating multi-agent systems

Everything above applies, plus a few things specific to multi-agent systems ([Chapter 9](./09_multi_agent_systems.md)):

- **Grade the end-to-end outcome first.** Users don't care which agent did what. If the final answer is right, the system worked.
- **Then grade components** to locate failures: was the plan sensible, did each worker return what its brief asked for, are the final report's claims traceable to worker findings? The MAST taxonomy in [Chapter 10](./10_orchestration_engineering.md) gives labels for what went wrong.
- **Compare with a single-agent baseline.** Multi-agent systems spend many more tokens. Anthropic reported that its research system used about 15× the tokens of a chat interaction. A multi-agent design earns its place only if it beats a well-built single agent by enough to justify the cost.
- **Measure efficiency**: tokens, wall-clock time and redundant work (two workers reading the same sources) per task.

Anthropic's team reported that a single LLM judge scoring each research report against a rubric (factual accuracy, citation accuracy, completeness, source quality and tool efficiency) was more consistent than several separate judges, and that about 20 real queries were enough to see the effect of early changes. That cuts against the one-criterion-per-judgment advice above, which is the real lesson: test judge designs against your own human labels rather than following rules blindly. And start small; the big effects are visible early.

## Online evaluation

Offline evals run before release, on tasks you chose. **Online evaluation** watches real traffic, which always contains things you didn't think of.

- **Sample production traces** and run your judges on them, so quality is tracked continuously, not only at release time.
- **Watch implicit signals**: users retrying, rephrasing, abandoning, editing the agent's output, or escalating to a human.
- **Track operational metrics**: cost per task, latency, tool error rates, step counts and guardrail triggers. A sudden change in any of them is often the first sign of a regression.
- **A/B test** significant changes on a slice of traffic.
- **Close the loop**: every production failure you find becomes a regression task.

## Reading public benchmarks

Public benchmarks help you choose models and follow the field. They don't replace evals on your own tasks.

| Benchmark | What the agent does | How it's graded |
|---|---|---|
| **SWE-bench** (Verified, Pro) | Fix real GitHub issues in real repositories | Hidden tests must pass |
| **Terminal-Bench** | Complete tasks in a terminal: build, configure, debug, wrangle data | Tests on the final state |
| **τ-bench** | Serve a simulated customer under airline, retail or telecom policies | Final database state; pass^k |
| **GAIA** | Answer real-world questions needing browsing, files and reasoning | Short exact answers |
| **OSWorld** | Operate desktop apps and operating systems | Scripts inspect the final machine state |
| **WebArena** | Complete tasks on realistic self-hosted websites | Functional checks |
| **BrowseComp** | Find hard-to-find facts through persistent browsing | Short verifiable answers |

Read every leaderboard with four caveats:

1. **Contamination.** Benchmark tasks leak into training data. In early 2026 OpenAI stopped reporting SWE-bench Verified, citing contamination and saturation, and recommended the harder SWE-bench Pro instead. Older benchmarks are especially suspect.
2. **The harness matters.** The same model scores very differently with different scaffolding, tools and budgets. A score describes a *model plus harness*, not a model alone.
3. **Cost and reliability are hidden.** Most leaderboards report a single pass rate, not pass^k, cost per task or time.
4. **Your tasks are not their tasks.** A model that tops a coding benchmark may still be wrong for your codebase, your tools and your users.

### The METR time horizon

METR measures agent capability in a way that is easy to grasp. It times human experts on a wide range of tasks, then finds the task length at which an agent succeeds 50% of the time: its **time horizon**. Over 2019–2025 that horizon doubled roughly every seven months, and METR's late-2026 update puts the recent doubling time at around 3.6 months. Treat the trend as a guide, not a forecast. The measure is a 50% success rate, so it describes capability (closer to pass@1) rather than reliability, and the tasks are mostly well-specified software work with clear feedback.

## An evaluation checklist

- **Read transcripts** before and after building metrics; error analysis drives everything else.
- **Grade outcomes first**; add trajectory checks only for safety, policy and cost.
- **Prefer code graders**; use calibrated model judges with binary, one-criterion rubrics for the rest.
- **Run repeated trials** and report pass^k for anything users see on every run.
- **Isolate trials** in fresh environments.
- **Keep two suites**: capability (to improve) and regression (to protect).
- **Track cost and latency** alongside quality.
- **Evaluate online**, and turn production failures into regression tasks.
- **Treat benchmarks** as a starting point for model choice, never as proof the agent works for you.

## Key takeaways

- Evals are the core tool for improving agents; without them, changes are guesses.
- Agents need repeated trials, fresh environments and state-based grading because they are non-deterministic, multi-path and side-effecting.
- Grade outcomes first; use code graders where possible, calibrated LLM judges where not, and humans to calibrate.
- **pass@k** measures capability; **pass^k** measures reliability. At 80% per run, pass^8 is under 17%.
- Error analysis (reading failed transcripts and counting failure modes) is the highest-leverage activity.
- Public benchmarks are contaminated, harness-dependent and not your tasks. Use them to shortlist models, then test on your own suite.

## What's Next

An agent that passes its evals can still be talked into doing something harmful by a web page, an email or a tool description. Next: keeping agents safe and secure.

**Next: [Chapter 19 — Safety & Security →](./19_safety_and_security.md)**

---

[← Previous: Chapter 17 — Production & Runtime](./17_production_and_runtime.md) · [Next: Chapter 19 — Safety & Security →](./19_safety_and_security.md)

*Last updated: December 2026*
