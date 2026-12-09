[← Back to Table of Contents](./README.md)

# Chapter 22 — Career Guide

Building agents is now a recognised kind of engineering work, with its own job titles, interview questions and portfolio expectations. But the field moves fast, and titles change faster than the work does. This chapter maps the roles to the skills this guide teaches. It shows how to prove those skills with evidence rather than demos, and how to prepare for interviews and keep up afterwards.

## What the work is

Most agent engineering is not prompt writing. It is software engineering around a model that is powerful but unreliable: deciding what the model sees, what it can do, how you'll know it worked, and what happens when it doesn't.

<div class="diagram">
<div class="diagram-title">Four skill areas behind every agent role</div>
<div class="diagram-grid cols-4">
  <div class="diagram-card accent">
    <div class="card-icon">💻</div>
    <div class="card-title">Software engineering</div>
    <div class="card-desc">APIs, async code, state, retries, testing, deployment. The harness is ordinary code, and most failures are ordinary bugs.</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">🧠</div>
    <div class="card-title">Model craft</div>
    <div class="card-desc">Context engineering, tool design, reasoning budgets, and knowing what current models do well and badly.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">📏</div>
    <div class="card-title">Evaluation</div>
    <div class="card-desc">Error analysis, eval sets, graders and the statistics to tell a real improvement from noise.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🛡️</div>
    <div class="card-title">Security and judgement</div>
    <div class="card-desc">Threat models, permissions, human oversight, and the sense to choose a workflow when an agent isn't needed.</div>
  </div>
</div>
</div>

Different roles weight these areas differently, but every role uses all four. An engineer who can build an agent but can't say how often it fails is only halfway there.

## Roles and titles

The same work goes by different names at different companies, and new titles appear every year. Read the job description, not the title. The table describes the common shapes of the work.

| Role (titles vary) | What the work looks like | Chapters to lean on |
|---|---|---|
| **AI engineer, agent engineer** | Builds agent features end to end: context, tools, the loop, evals and shipping | Parts 1–2, [14](./14_build_your_first_agent.md), [16](./16_agentic_design_patterns.md)–[18](./18_evaluation.md) |
| **Applied AI or forward-deployed engineer** | Works inside a customer's team, on their data and systems: scopes the problem, prototypes, ships and measures | [1](./01_what_are_agents.md), [13](./13_agentic_frameworks.md)–[16](./16_agentic_design_patterns.md), [18](./18_evaluation.md) |
| **AI platform or infrastructure engineer** | Owns what many agents share: model gateways, sandboxes, durable execution, tracing and cost controls | [12](./12_agent_interoperability.md), [17](./17_production_and_runtime.md), [19](./19_safety_and_security.md) |
| **Evaluation engineer** | Builds eval sets, graders and dashboards, runs error analysis, and decides whether a change is an improvement | [18](./18_evaluation.md) |
| **Agent security engineer or AI red teamer** | Threat-models agents, tests prompt injection, designs permissions and checks the supply chain | [12](./12_agent_interoperability.md), [19](./19_safety_and_security.md) |
| **Research engineer (post-training)** | Builds RL environments, rewards and graders; runs training and analyses what the model learned | [18](./18_evaluation.md), [20](./20_training_agentic_models.md) |
| **Solutions architect** | Designs agent systems with customers: framework, deployment, integration and governance | [12](./12_agent_interoperability.md)–[13](./13_agentic_frameworks.md), [16](./16_agentic_design_patterns.md)–[17](./17_production_and_runtime.md), [21](./21_open_source_landscape.md) |
| **Product manager for AI products** | Decides where an agent helps, defines success and the eval that measures it, and sets the level of human oversight | [1](./01_what_are_agents.md), [16](./16_agentic_design_patterns.md), [18](./18_evaluation.md)–[19](./19_safety_and_security.md) |

> **Tip:** Job descriptions name the tools a team uses today: a framework, a vector database, a cloud. Those change. The skills underneath them (the loop, context, evals, security) transfer. Learn one stack well enough to ship, then learn the concepts well enough to switch.

## A skills roadmap

The roadmap follows the guide's six parts in three stages. Each row is something you should be able to *do*, not just recognise. If you can't do one yet, the chapter on the right covers it.

### Stage 1: Foundations (Parts 1 and 2)

| You can… | Chapters |
|---|---|
| Explain when a workflow beats an agent, and why | [1](./01_what_are_agents.md), [16](./16_agentic_design_patterns.md) |
| Write the agent loop on the raw API from memory, with its stop conditions | [4](./04_the_agent_loop.md), [14](./14_build_your_first_agent.md) |
| Estimate what a 30-step run costs, and how much prompt caching saves | [5](./05_context_engineering.md) |
| Design a tool: its name, description, strict schema, and errors the model can act on | [6](./06_tools_mcp_and_skills.md) |
| Choose between a tool, an MCP server, a skill and a hook | [6](./06_tools_mcp_and_skills.md) |
| Design memory: what gets written, when, by whom, and how it is found again | [7](./07_memory_systems.md) |
| Decide how much reasoning to spend on a step, and where verification goes | [8](./08_planning_and_reasoning.md) |

### Stage 2: Systems (Parts 3 and 4)

| You can… | Chapters |
|---|---|
| Argue for or against multiple agents on a given task, with token cost in the argument | [9](./09_multi_agent_systems.md) |
| Turn a request into a task graph and briefs, and handle a worker that fails | [10](./10_orchestration_engineering.md) |
| Say when a swarm helps, and how swarms fail | [11](./11_agent_swarms.md) |
| Explain what MCP, A2A and AG-UI each connect | [12](./12_agent_interoperability.md) |
| Build the same small agent in two frameworks and name what actually differs | [13](./13_agentic_frameworks.md) |
| Build an agent with an eval, and tests that spend no tokens | [14](./14_build_your_first_agent.md), [15](./15_build_a_multi_agent_orchestrator.md) |
| Pick a design pattern and justify each step up the ladder | [16](./16_agentic_design_patterns.md) |

### Stage 3: Production (Parts 5 and 6)

| You can… | Chapters |
|---|---|
| Make a loop survive a crash without repeating side effects | [17](./17_production_and_runtime.md) |
| Read a trace and find where the tokens and the time went | [17](./17_production_and_runtime.md) |
| Build an eval from real failures, and report pass^k and cost per task | [18](./18_evaluation.md) |
| Threat-model an agent and break the lethal trifecta in its design | [19](./19_safety_and_security.md) |
| Explain how training on agent trajectories shapes the models you build on | [20](./20_training_agentic_models.md) |
| Judge an open-source project before you depend on it | [21](./21_open_source_landscape.md) |

## Learn by doing

Reading builds vocabulary; building builds skill. This guide is designed around a loop:

<div class="diagram">
<div class="diagram-title">How to work through a chapter</div>
<div class="cycle">
  <div class="cycle-step blue">📖 Read the chapter</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">⚗️ Change one thing in its lab and predict the result</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step accent">✅ Answer the end-of-chapter check</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">🛠️ Build or extend the example</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step orange">📝 Write down what broke and why</div>
</div>
</div>

- **Labs.** The [interactive labs](https://divine-benevolence.github.io/agents/labs.html) model real trade-offs: the agent loop, context windows, orchestration, swarms, architecture choice, pass^k and the lethal trifecta. Predict what will happen before you move a slider.
- **Checks.** Each chapter ends with a short quiz on the site. Every answer comes with an explanation, so wrong answers teach too.
- **Glossary and flashcards.** The [glossary](https://divine-benevolence.github.io/agents/glossary.html) has every term in the guide, a concept map, and [flashcards](https://divine-benevolence.github.io/agents/glossary.html#flashcards) that bring back the terms you miss more often. A few minutes a day keeps the vocabulary fresh, which helps in interviews.
- **Examples.** Five runnable projects in [`examples/`](https://github.com/divine-benevolence/agents/tree/main/examples), each with offline tests. They are the starting points for the portfolio below.

## Build a portfolio with evidence

A demo shows that something worked once. **Evidence shows how often it works, what it costs, and how it fails**, and that is what separates agent engineering from prompt tinkering. Whatever you build, include these six things:

<div class="diagram">
<div class="diagram-title">What a strong agent project includes</div>
<div class="diagram-grid cols-3">
  <div class="diagram-card accent">
    <div class="card-icon">🎯</div>
    <div class="card-title">The problem, and why an agent</div>
    <div class="card-desc">Who it's for, and the simpler design you considered first. Say why it wasn't enough.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">📏</div>
    <div class="card-title">An eval</div>
    <div class="card-desc">Real cases, a stated grader, several trials per case. Report pass@1 and pass^k.</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">💰</div>
    <div class="card-title">Cost and latency</div>
    <div class="card-desc">Measured per task from the usage data, not estimated. Include the slow cases, not just the median.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🔭</div>
    <div class="card-title">A trace</div>
    <div class="card-desc">One run, step by step: what the model saw, which tools it called, and what came back.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🧯</div>
    <div class="card-title">Failure analysis</div>
    <div class="card-desc">Three runs that went wrong: the cause, the fix, and the eval case you added so it can't recur unnoticed.</div>
  </div>
  <div class="diagram-card red">
    <div class="card-icon">🔐</div>
    <div class="card-title">A threat model</div>
    <div class="card-desc">What the agent can read, write and reach. Does it have all three legs of the lethal trifecta?</div>
  </div>
</div>
</div>

### Six projects to start from

Each project starts from an example in this repository, so you begin with working, tested code and spend your time on the part that shows judgement.

| Project | Start from | Make it yours | What it shows |
|---|---|---|---|
| **A cited research assistant** | [`examples/first_agent`](https://github.com/divine-benevolence/agents/tree/main/examples/first_agent) ([Ch 14](./14_build_your_first_agent.md)) | Point it at a real document set. Grow the eval to 30 or more cases drawn from real questions, and report pass^3 and cost per answer | The loop, tools, grounding and evals |
| **A tool server for a real system** | [`examples/mcp_notes`](https://github.com/divine-benevolence/agents/tree/main/examples/mcp_notes) ([Ch 6](./06_tools_mcp_and_skills.md)) | Wrap an API you use, such as an issue tracker or a calendar. Keep permissions narrow, and add a test where a document tries to inject instructions | Tool design, MCP and security |
| **One agent or many?** | [`examples/multi_agent_orchestrator`](https://github.com/divine-benevolence/agents/tree/main/examples/multi_agent_orchestrator) ([Ch 15](./15_build_a_multi_agent_orchestrator.md)) | Run the same questions through a single agent and through the orchestrator. Compare quality, tokens and wall-clock time, and say when each wins | Orchestration and honest trade-offs |
| **An approval workflow** | [`examples/design_patterns`](https://github.com/divine-benevolence/agents/tree/main/examples/design_patterns) ([Ch 16](./16_agentic_design_patterns.md)) | A refund or access-request flow that pauses for a human, survives a restart while it waits, and keeps an audit log | Human in the loop and guardrails |
| **A durable, traced agent** | [`examples/production`](https://github.com/divine-benevolence/agents/tree/main/examples/production) ([Ch 17](./17_production_and_runtime.md)) | Kill it mid-run and resume it. Send its traces to an OpenTelemetry backend, and chart cost per task across a batch | Runtime engineering and observability |
| **A long-running coding harness** | [Ch 17's long-running agents](./17_production_and_runtime.md#long-running-agents) | Build a small app across many sessions with a feature list, a progress file and an end-to-end test in every session | Harness design and verification |

> **Key idea:** One project done properly, with an eval, a trace, costs and an honest failure analysis, is worth more than five demos. A reviewer can check your numbers. They can't check a video.

### A write-up template

Put this at the top of each project's README. The numbers below are placeholders: replace them with your own, and say how you measured them.

```markdown
# Project name

## Problem
Who it's for and what they do today. One paragraph.

## Design
Why an agent (or why a workflow). The simpler design you tried first.
Diagram: model, tools, memory, and where a human approves.

## Results
Eval: 40 cases from real questions; grader: test suite + rubric judge.
Trials: 5 per case. pass@1 0.86, pass^5 0.61.
Cost: $0.04 median, $0.19 worst case per task. Latency: 38 s median, 2 min worst.
Model and SDK versions: pinned in requirements.txt and .env.example.

## Failures
1. What happened, the root cause, the fix, and the eval case added.
2. ...
3. ...

## Security
What it can read, write and reach. The trifecta check. What needs approval.

## What I'd do next
```

Some habits make the numbers believable:

- **Publish the eval** (or a sample of it) and the grader, so others can rerun it.
- **Run each case several times.** One run per case hides the variance that matters most to users.
- **Record versions.** Results change when the model or the SDK does. Read model names from configuration, not code.
- **Keep secrets out of the repository.** Commit an `.env.example` with placeholder values.
- **Lead with the write-up, not the video.** A short recording helps, after the numbers.

## Interview preparation

Interviews for agent roles tend to mix four things: concepts, system design, production judgement and coding. Prepare for questions like these. For each, the middle column lists what a strong answer covers, and the last column says where to revise.

### Concepts

| Question | A strong answer covers | Revise |
|---|---|---|
| What makes something an agent rather than a workflow? | Who decides the next step: the model or your code. The cost, latency and predictability trade-off. Start with the simplest design that works | [1](./01_what_are_agents.md), [16](./16_agentic_design_patterns.md) |
| Walk me through one turn of the agent loop. | Assembling context, the model call, tool-use blocks, running tools, returning results (errors included), and the stop conditions: done, step cap, budget | [4](./04_the_agent_loop.md) |
| Why does context engineering matter more than prompt wording? | Attention is finite and long contexts degrade. The agent re-reads everything every step. Write, select, compress, isolate | [5](./05_context_engineering.md) |
| Tool, MCP server, skill or hook: when do you use each? | A tool is an action. MCP shares tools across hosts. A skill is know-how loaded on demand. A hook is a rule that must always run | [6](./06_tools_mcp_and_skills.md) |
| Why do newer models work better in agent loops? | Reinforcement learning on multi-step trajectories with verifiable rewards, and training on the harnesses they run in | [20](./20_training_agentic_models.md) |

### System design

| Question | A strong answer covers | Revise |
|---|---|---|
| Design a support agent that can issue refunds. | Routing, narrow tools, human approval above a threshold, an audit log, an eval built from real tickets, and what happens when it's unsure | [16](./16_agentic_design_patterns.md), [19](./19_safety_and_security.md) |
| One agent or several for this task? | Breadth that parallelises versus decisions that need shared context. Multi-agent runs cost several times more tokens. Failure modes of each | [9](./09_multi_agent_systems.md), [10](./10_orchestration_engineering.md) |
| How would you run an agent for hours or days? | Durable checkpoints, progress files and a feature list, compaction, one verified increment at a time, and a clean state at the end of each session | [17](./17_production_and_runtime.md) |
| When would you use a swarm? | Work that splits into many independent, verifiable pieces, such as a migration or a test backlog. Atomic claims and isolated workspaces. Correlated errors, and caps on spawning and spend | [11](./11_agent_swarms.md) |
| How should two agents from different vendors work together? | A2A for agent to agent, MCP for tools, and authentication and trust at every boundary | [12](./12_agent_interoperability.md) |

### Production and reliability

| Question | A strong answer covers | Revise |
|---|---|---|
| How do you know a change made the agent better? | Error analysis first, then an eval set with several trials per case, a fixed grader, and comparison with variance in mind. Then online monitoring | [18](./18_evaluation.md) |
| What is the difference between pass@k and pass^k? | At least one of k attempts succeeds, versus all k succeed. Capability versus reliability. Which one your users experience | [18](./18_evaluation.md) |
| Costs doubled overnight. How do you investigate? | Traces and usage per step. Cache hit rate (did something change the prompt prefix?), longer loops, retries, a model change | [5](./05_context_engineering.md), [17](./17_production_and_runtime.md) |
| The process crashes in the middle of a tool call. What happens? | Checkpoint after every step, resume from the last one, and make side effects idempotent with a key per tool call | [17](./17_production_and_runtime.md) |

### Security

| Question | A strong answer covers | Revise |
|---|---|---|
| What is the lethal trifecta, and how do you break it? | Private data, untrusted content and a way to send data out. Remove one leg per task: limit tools, sandbox the network, or split the work | [19](./19_safety_and_security.md) |
| How do you defend against prompt injection? | There is no complete fix in the model. Architectural patterns (plan-then-execute, dual LLM), least privilege, sandboxes, approval for consequential actions, monitoring | [19](./19_safety_and_security.md) |

### Coding exercises

Expect to write some of these live or as a take-home. Practise them until they're routine:

1. **The agent loop** on a raw model API, with tools, a step cap and error results ([Ch 4](./04_the_agent_loop.md), [Ch 14](./14_build_your_first_agent.md)).
2. **A tool with a strict schema** and validation of the model's input ([Ch 6](./06_tools_mcp_and_skills.md)).
3. **An eval harness** that runs each case k times and reports pass@k and pass^k ([Ch 14](./14_build_your_first_agent.md), [Ch 18](./18_evaluation.md)).
4. **Checkpoint and resume** for a loop that has side effects ([Ch 17](./17_production_and_runtime.md)).
5. **A router, or an evaluator-optimizer loop**, as a workflow ([Ch 16](./16_agentic_design_patterns.md)).
6. **A human approval gate** that pauses a run and resumes it later ([Ch 16](./16_agentic_design_patterns.md)).

> **Tip:** In a take-home, the eval and the write-up are the parts that set you apart. Spend the first hour making the task measurable, and say in the README what you would do with more time.

## A 12-week plan

Plan on about ten hours a week. It follows the guide's order, with one change: evaluation comes early, because every project after it needs one.

| Week | Read | Build | You'll have |
|---|---|---|---|
| 1 | Ch [1](./01_what_are_agents.md)–[4](./04_the_agent_loop.md) | Step through the agent loop lab; write a loop from memory | A 50-line agent |
| 2 | Ch [5](./05_context_engineering.md)–[6](./06_tools_mcp_and_skills.md) | The context playground; run and extend the MCP notes server | An MCP server with tests |
| 3 | Ch [7](./07_memory_systems.md)–[8](./08_planning_and_reasoning.md) | Add retrieval or memory to your agent | A design note on what it remembers |
| 4 | Ch [13](./13_agentic_frameworks.md)–[14](./14_build_your_first_agent.md) | The research assistant, with its eval and offline tests | Project 1, first version |
| 5 | Ch [18](./18_evaluation.md) | The pass@k lab; grow the eval from real failures, with error analysis | pass^k and cost per task |
| 6 | Ch [9](./09_multi_agent_systems.md)–[10](./10_orchestration_engineering.md) | The orchestration lab; write three delegation briefs | A task graph for a real question |
| 7 | Ch [11](./11_agent_swarms.md)–[12](./12_agent_interoperability.md), [15](./15_build_a_multi_agent_orchestrator.md) | Build the orchestrator; compare it with one agent | Project 2 |
| 8 | Ch [16](./16_agentic_design_patterns.md) | The architecture picker; add an approval gate | Project 3 |
| 9 | Ch [17](./17_production_and_runtime.md) | Make one project durable and traced | Crash-and-resume demo, cost chart |
| 10 | Ch [19](./19_safety_and_security.md) | The trifecta lab; threat-model your projects; add injection tests | Security notes in each README |
| 11 | Ch [20](./20_training_agentic_models.md)–[21](./21_open_source_landscape.md) | Read a real agent's source; open a first contribution | An open-source pull request |
| 12 | This chapter | Finish the write-ups; practise the interview questions aloud | A portfolio you can talk through |

If you already build software for a living, you can move faster through weeks 1–3. If you're newer to programming, take longer over weeks 4–9: they are where the skills are built.

## Contributing to open source

Contributions to agent projects show that you can read unfamiliar code, work with maintainers and ship to a standard someone else set. [Chapter 21](./21_open_source_landscape.md) maps the ecosystem; [How to judge a project](./21_open_source_landscape.md#how-to-judge-a-project) helps you pick one that is active and well run.

Good first contributions:

- **Reproduce a bug** from the issue tracker and add a failing test. Even without a fix, that saves maintainers time.
- **Improve an example** so it runs on the current release. Agent libraries change quickly, and their examples go stale.
- **Add eval cases** to an open benchmark or eval harness, especially ones drawn from real failures.
- **Write an integration**, such as an MCP server for a tool you know well, with tests and clear permissions.

Read `CONTRIBUTING.md` first, keep pull requests small, and explain the *why* in the description.

## Researching pay

This guide doesn't publish salary figures. They vary by country, city, company stage and level, and they go out of date quickly. Research the current numbers yourself:

- **Posted ranges.** Many job ads now include a pay range, and several US states, including California, Colorado, New York and Washington, require one. Collect ranges for the same level across several companies.
- **Self-reported data.** Sites such as Levels.fyi and Glassdoor aggregate reported offers. Check the sample size and the date; a handful of entries says little.
- **Total compensation.** Compare base salary, bonus and equity separately. Equity in a private company is uncertain and hard to sell, so value it cautiously.
- **Ask early.** Recruiters can often share the range for a role, and asking early saves both sides time.

## Keeping up

The field changes monthly, but most of the change is in products, not principles. Some habits keep you current without drowning:

- **Follow primary sources.** Read the documentation and release notes of the models and SDKs you use, the engineering blogs of the teams that build them, and the papers behind techniques you rely on. Summaries are often late, and sometimes wrong.
- **Build something small when a feature ships.** An hour with a new API teaches more than a week of reading about it.
- **Rerun your evals when a model changes.** It is the only way to know whether an upgrade helps *your* task.
- **Keep a reading list.** Start with the [essential reading](./21_open_source_landscape.md#essential-reading) in Chapter 21, and add to it.

## Key takeaways

- Agent roles combine **software engineering, model craft, evaluation, and security and judgement**. Titles vary; read the job description.
- Measure your skills by **what you can do**, stage by stage: from writing the loop, to designing systems, to running them safely in production.
- A strong portfolio shows **evidence**: an eval with pass^k, measured cost and latency, a trace, failure analysis and a threat model.
- Prepare for interviews across **concepts, system design, production and security**, and practise the core coding exercises until they're routine.
- Stay current through **primary sources, small builds and your own evals**, not headlines.

## What's Next

That's the end of the guide, but not of learning. Revisit the [interactive labs](https://divine-benevolence.github.io/agents/labs.html), drill the [flashcards](https://divine-benevolence.github.io/agents/glossary.html#flashcards), and pick a first project from the table above. Then build something, measure it honestly, and write up what you learned.

**[Back to the Table of Contents →](./README.md)**

---

[← Previous: Chapter 21 — Open Source Landscape](./21_open_source_landscape.md) · [Back to Table of Contents →](./README.md)

*Last updated: December 2026*
