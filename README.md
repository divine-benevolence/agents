# AI Agents — The Complete Guide

> An interactive guide to how modern AI agents work, and how to build, orchestrate, evaluate and secure them: from a single agent loop to multi-agent systems and swarms.

**Read it on the site: [divine-benevolence.github.io/agents](https://divine-benevolence.github.io/agents/)**. The site adds interactive labs, a searchable glossary with a concept map and flashcards, a check at the end of every chapter, and progress tracking. Every chapter also reads well right here on GitHub.

## What's inside

- **22 chapters in six parts**, from what an agent is to how agentic models are trained.
- **7 interactive labs**: the agent loop, the context window, multi-agent orchestration, swarms, architecture choice, pass@k vs pass^k, and the lethal trifecta.
- **A glossary of 268 terms**, with a concept map of how they connect and spaced-repetition flashcards.
- **110 end-of-chapter questions**, each with an explanation.
- **[The Big Picture](https://divine-benevolence.github.io/agents/big_picture.html)**: one small job, from the request to the finished repair, on one roll of paper.
- A summary for a ten-year-old at the end of every chapter, with something to try.
- **5 runnable projects** in [`examples/`](./examples), each with offline tests that need no API key.

## Who this is for

Developers and ML practitioners who want to understand agents properly: not just call a framework, but know what happens in the loop, why multi-agent systems cost what they do, how to tell whether an agent works, and how to keep it safe. You need some Python. Everything else is explained as it comes up.

## Table of contents

### Foundations

*What an agent is, where it came from, and the loop at its heart.*

| # | Chapter | What you'll learn |
|---|---|---|
| 1 | [What Are Agents?](./01_what_are_agents.md) | Workflows vs. agents, the autonomy spectrum, and when an agent is the wrong tool. |
| 2 | [History & Evolution](./02_history_and_evolution.md) | From ELIZA to ReAct to reasoning models, protocols and swarms in 2026. |
| 3 | [Anatomy of an Agent](./03_anatomy_of_an_agent.md) | Model + harness: the LLM, context, tools, memory and planning that make an agent. |
| 4 | [The Agent Loop](./04_the_agent_loop.md) | Observe → think → act, stop conditions, interleaved thinking and steering. ⚗️ Lab: Agent loop stepper. |

### Single-Agent Engineering

*Context, tools, memory and reasoning: the craft of one good agent.*

| # | Chapter | What you'll learn |
|---|---|---|
| 5 | [Context Engineering](./05_context_engineering.md) | Curating every token the model sees: rot, compaction, caching, just-in-time retrieval. ⚗️ Lab: Context window playground. |
| 6 | [Tools, MCP & Skills](./06_tools_mcp_and_skills.md) | Tool design, function calling, code as action, computer use, MCP, Agent Skills and hooks. |
| 7 | [Memory Systems](./07_memory_systems.md) | Working, episodic, semantic and procedural memory; agentic RAG and memory tools. |
| 8 | [Planning & Reasoning](./08_planning_and_reasoning.md) | Reasoning models, CoT, ReAct, plan-and-execute, LLMCompiler, Reflexion and plan mode. |

### Multi-Agent Systems & Swarms

*Subagents, orchestration, swarms and the protocols that connect agents.*

| # | Chapter | What you'll learn |
|---|---|---|
| 9 | [Multi-Agent Systems](./09_multi_agent_systems.md) | Why and when to go multi-agent, the primitives, and every major topology. ⚗️ Lab: Orchestration playground. |
| 10 | [Orchestration Engineering](./10_orchestration_engineering.md) | Task graphs, scheduling, claiming, effort scaling, aggregation, failure handling. |
| 11 | [Agent Swarms](./11_agent_swarms.md) | Decentralised agents at scale: stigmergy, shared task boards, agent teams, parallel RL. ⚗️ Lab: Swarm simulator. |
| 12 | [Agent Interoperability](./12_agent_interoperability.md) | MCP vs. A2A, AG-UI, AGENTS.md, Agent Skills and the Agentic AI Foundation. |

### Building

*Frameworks, hands-on builds and the patterns that recur in real systems.*

| # | Chapter | What you'll learn |
|---|---|---|
| 13 | [Agentic Frameworks & SDKs](./13_agentic_frameworks.md) | Claude Agent SDK, OpenAI Agents SDK, Google ADK, LangGraph, CrewAI and more, compared. |
| 14 | [Build Your First Agent](./14_build_your_first_agent.md) | Hands-on: a cited research assistant on the raw API, with an eval, offline tests and an SDK version. |
| 15 | [Build a Multi-Agent Orchestrator](./15_build_a_multi_agent_orchestrator.md) | Hands-on: a lead agent that plans, fans out parallel workers and synthesises. |
| 16 | [Agentic Design Patterns](./16_agentic_design_patterns.md) | Workflow and agent patterns, guardrails and human in the loop, with runnable code. ⚗️ Lab: Architecture picker. |

### Production

*Runtime engineering, evaluation, and keeping agents safe.*

| # | Chapter | What you'll learn |
|---|---|---|
| 17 | [Production & Runtime](./17_production_and_runtime.md) | Retries, streaming, checkpoints, cost, tracing, long-running harnesses and sandboxes. |
| 18 | [Evaluating Agents](./18_evaluation.md) | Outcome vs. trajectory evals, LLM judges, pass@k vs. pass^k, benchmarks. ⚗️ Lab: pass@k vs pass^k. |
| 19 | [Safety & Security](./19_safety_and_security.md) | Prompt injection, the lethal trifecta, OWASP agentic risks and real defences. ⚗️ Lab: Lethal trifecta lab. |

### Beyond

*How agentic models are trained, the ecosystem, and your career.*

| # | Chapter | What you'll learn |
|---|---|---|
| 20 | [How Agentic Models Are Trained](./20_training_agentic_models.md) | Agentic RL, environments, verifiable rewards, reward hacking and parallel-agent RL. |
| 21 | [Open Source Landscape](./21_open_source_landscape.md) | Frameworks, protocols, coding agents, sandboxes, evals and open models, and how to judge a project. |
| 22 | [Career Guide](./22_career_guide.md) | Roles, a skills roadmap, a portfolio built on evidence, interview preparation and a 12-week plan. |

## Interactive labs

Each lab models a real engineering trade-off with simplified, illustrative numbers. All seven are on the [labs page](https://divine-benevolence.github.io/agents/labs.html), and each also appears in its chapter.

| Lab | What you explore | Chapter |
|---|---|---|
| **Agent loop stepper** | Step through a real coding-agent run; watch the context fill, what gets cached, and what compaction does | [4](./04_the_agent_loop.md) |
| **Context window playground** | Build a context from parts, apply context-engineering techniques, and watch tokens, cost and quality risk change | [5](./05_context_engineering.md) |
| **Orchestration playground** | Run one task through seven multi-agent topologies and compare time, tokens, cost and robustness | [9](./09_multi_agent_systems.md) |
| **Swarm simulator** | Workers claim tasks from a shared board; add workers, remove locks, and see where scaling stops | [11](./11_agent_swarms.md) |
| **Architecture picker** | Describe your task and get a recommended architecture, with the reasoning behind it | [16](./16_agentic_design_patterns.md) |
| **pass@k vs pass^k** | Why a demo that works most of the time fails in production | [18](./18_evaluation.md) |
| **Lethal trifecta lab** | Toggle an agent's capabilities and defences, then replay a prompt-injection attack | [19](./19_safety_and_security.md) |

## Runnable examples

| Example | What it is | Chapter |
|---|---|---|
| [`big-picture`](./examples/big-picture) | The rounding bug that the agent repairs on [The Big Picture](https://divine-benevolence.github.io/agents/big_picture.html), with its test | The Big Picture |
| [`first_agent`](./examples/first_agent) | A research assistant that answers questions about a folder of documents with checked citations; an eval, offline tests and a Claude Agent SDK version | [14](./14_build_your_first_agent.md) |
| [`mcp_notes`](./examples/mcp_notes) | An MCP server over a folder of notes, with elicitation, and an agent that uses it | [6](./06_tools_mcp_and_skills.md) |
| [`multi_agent_orchestrator`](./examples/multi_agent_orchestrator) | A lead agent that plans a task graph, runs parallel workers and synthesises a report | [15](./15_build_a_multi_agent_orchestrator.md) |
| [`design_patterns`](./examples/design_patterns) | Prompt chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer, guardrails and a durable human approval | [16](./16_agentic_design_patterns.md) |
| [`production`](./examples/production) | An agent loop with retries, streaming, crash-safe checkpoints, a budget and OpenTelemetry traces | [17](./17_production_and_runtime.md) |

The examples read model names from environment variables, so they work with whichever current model you choose. Each folder's README explains how to run it.

## Reading paths

The same paths are on the site's homepage.

**I want to build something.** [1](./01_what_are_agents.md) → [4](./04_the_agent_loop.md) → [5](./05_context_engineering.md) → [6](./06_tools_mcp_and_skills.md) → [13](./13_agentic_frameworks.md) → [14](./14_build_your_first_agent.md): the shortest route from zero to a working, well-engineered agent.

**Multi-agent systems and swarms.** [4](./04_the_agent_loop.md) → [5](./05_context_engineering.md) → [9](./09_multi_agent_systems.md) → [10](./10_orchestration_engineering.md) → [11](./11_agent_swarms.md) → [12](./12_agent_interoperability.md) → [15](./15_build_a_multi_agent_orchestrator.md): subagents, topologies, orchestration engineering, swarms, A2A, and a hands-on orchestrator build.

**Deep understanding.** Parts 1–3 in order (chapters 1–11), then [20](./20_training_agentic_models.md) on how agentic models are trained. Use the labs as you go.

**Ship to production.** [5](./05_context_engineering.md) → [10](./10_orchestration_engineering.md) → [16](./16_agentic_design_patterns.md) → [17](./17_production_and_runtime.md) → [18](./18_evaluation.md) → [19](./19_safety_and_security.md): what separates demos from products.

**Interview prep.** [3](./03_anatomy_of_an_agent.md) → [5](./05_context_engineering.md) → [9](./09_multi_agent_systems.md) → [16](./16_agentic_design_patterns.md) → [18](./18_evaluation.md) → [19](./19_safety_and_security.md) → [22](./22_career_guide.md), and drill the glossary flashcards as you go.

## Building the site locally

The site is built with Jekyll, as GitHub Pages builds it.

```bash
bundle install
bundle exec jekyll serve      # http://localhost:4000/agents/
python3 scripts/check_data.py # validate the glossary, quizzes and chapter list
```

Chapter order, titles, summaries and labs live in [`_data/chapters.yml`](./_data/chapters.yml); the glossary in [`_data/glossary.yml`](./_data/glossary.yml); the end-of-chapter questions in [`_data/quizzes.yml`](./_data/quizzes.yml).

## Changelog

| Date | Changes |
|---|---|
| December 2026 | **The 2026 edition.** Restructured into 22 chapters in six parts. New chapters on context engineering, orchestration engineering, agent swarms, interoperability, building a multi-agent orchestrator, evaluation, safety and security, and how agentic models are trained. Every other chapter rewritten for current models, APIs and practice. New site with interactive labs, a glossary with a concept map and flashcards, end-of-chapter checks and progress tracking. Five runnable examples with offline tests. Old chapter links redirect to their new homes. |
| April 2026 | First release: 14 chapters. |

## Licence

[MIT](./LICENSE).

---

*Last updated: December 2026*
