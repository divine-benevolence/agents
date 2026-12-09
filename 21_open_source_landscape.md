[← Back to Table of Contents](./README.md)

# Chapter 21 — Open Source Landscape

Nearly every layer of the agent stack has strong open-source options. Frameworks, protocols, coding agents, memory stores, evaluation harnesses, tracing tools, inference servers and the models themselves can all be open. This chapter is a map of that landscape, organised by layer. It also covers how to judge a project before you depend on it, and how to learn by reading the code of real agents.

The ecosystem moves fast: projects get renamed, change owners or go quiet within a year. Every project below was checked in December 2026 against its package registry, which shows recent releases and the current repository. Use the checklist in [How to judge a project](#how-to-judge-a-project) to re-check any of them before you build on it.

<div class="diagram">
<div class="diagram-title">The open-source agent stack</div>
<div class="diagram-grid cols-4">
  <div class="diagram-card accent">
    <div class="card-icon">🧱</div>
    <div class="card-title">Frameworks and SDKs</div>
    <div class="card-desc">The loop, tools, state and multi-agent wiring</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🔌</div>
    <div class="card-title">Protocols</div>
    <div class="card-desc">MCP, A2A, AG-UI, Agent Skills, OpenTelemetry</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">💻</div>
    <div class="card-title">Coding agents</div>
    <div class="card-desc">Complete agents you can run and read</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🌐</div>
    <div class="card-title">Tools and sandboxes</div>
    <div class="card-desc">Browsers, code execution, integrations</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🧠</div>
    <div class="card-title">Memory and retrieval</div>
    <div class="card-desc">Memory layers, knowledge graphs, vector stores</div>
  </div>
  <div class="diagram-card yellow">
    <div class="card-icon">⏳</div>
    <div class="card-title">Durable execution</div>
    <div class="card-desc">Workflows that survive crashes and long waits</div>
  </div>
  <div class="diagram-card pink">
    <div class="card-icon">🔭</div>
    <div class="card-title">Evals and observability</div>
    <div class="card-desc">Test harnesses, benchmarks, tracing</div>
  </div>
  <div class="diagram-card red">
    <div class="card-icon">🖥️</div>
    <div class="card-title">Models and serving</div>
    <div class="card-desc">Open-weight models and inference servers</div>
  </div>
</div>
</div>

## Frameworks and SDKs

[Chapter 13](./13_agentic_frameworks.md) compares the main frameworks in depth, with the same agent written in seven of them. Here is the wider field:

| Project | Languages | Best known for |
|---|---|---|
| [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-python) | Python, TypeScript | Claude Code's agent loop and built-in tools as a library |
| [OpenAI Agents SDK](https://github.com/openai/openai-agents-python) | Python, TypeScript | A small set of primitives: agents, tools, handoffs, guardrails, sessions, tracing |
| [Google ADK](https://github.com/google/adk-python) | Python, TypeScript, Go, Java | Multi-agent apps with workflow agents and deployment on Google Cloud |
| [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) | Python, .NET | The successor to AutoGen and Semantic Kernel's agent features; graph workflows |
| [LangGraph](https://github.com/langchain-ai/langgraph) and [LangChain](https://github.com/langchain-ai/langchain) | Python, JavaScript | Stateful graphs with checkpoints and interrupts; `create_agent` with middleware |
| [Deep Agents](https://github.com/langchain-ai/deepagents) | Python | A ready-made harness with planning, a virtual file system and subagents, on LangGraph |
| [Pydantic AI](https://github.com/pydantic/pydantic-ai) | Python | Type-safe agents, structured outputs and dependency injection |
| [Strands Agents](https://strandsagents.com) | Python, TypeScript | Model-driven agents with little scaffolding, from AWS |
| [CrewAI](https://github.com/crewAIInc/crewAI) | Python | Role-based crews of agents, plus event-driven flows |
| [Mastra](https://github.com/mastra-ai/mastra) | TypeScript | Agents, workflows, memory and evals for TypeScript teams |
| [AI SDK](https://github.com/vercel/ai) (Vercel) | TypeScript | Streaming, tool calling and agent loops for web apps, across providers |
| [smolagents](https://github.com/huggingface/smolagents) | Python | Minimal agents that act by writing code |
| [Agno](https://github.com/agno-agi/agno) | Python | Agents and teams with memory, knowledge and a runtime |
| [Letta](https://github.com/letta-ai) | Python, TypeScript | Stateful agents with self-editing memory, from the MemGPT authors |
| [DSPy](https://github.com/stanfordnlp/dspy) | Python | Programs of LLM calls whose prompts are *optimised* against a metric, not hand-written |
| [LlamaIndex](https://github.com/run-llama/llama_index) and [Haystack](https://github.com/deepset-ai/haystack) | Python | Retrieval-heavy agents over your own data |

> **Tip**: **AutoGen** is in maintenance mode; its last release was in September 2025. Microsoft points new projects to Microsoft Agent Framework. Old tutorials still teach AutoGen, so check a framework's release history before you follow a guide.

## Protocols

The protocols are open specifications with open-source SDKs, and the main ones now sit under neutral foundations ([Chapter 12](./12_agent_interoperability.md)).

| Protocol | Connects | Open-source pieces |
|---|---|---|
| [Model Context Protocol](https://modelcontextprotocol.io) | Agents ↔ tools and data | The spec, official SDKs ([Python](https://github.com/modelcontextprotocol/python-sdk), [TypeScript](https://github.com/modelcontextprotocol/typescript-sdk) and more), [reference servers](https://github.com/modelcontextprotocol/servers), the MCP Inspector |
| [Agent2Agent (A2A)](https://github.com/a2aproject/A2A) | Agents ↔ agents | The spec and SDKs such as [a2a-python](https://github.com/a2aproject/a2a-python) |
| [AG-UI](https://github.com/ag-ui-protocol/ag-ui) | Agents ↔ user interfaces | The event spec and client libraries |
| [Agent Skills](https://agentskills.io) | Agents ↔ packaged know-how | The `SKILL.md` format ([Chapter 6](./06_tools_mcp_and_skills.md)) |
| [AGENTS.md](https://agents.md) | Agents ↔ repositories | A plain Markdown file of instructions for coding agents |
| [OpenTelemetry GenAI conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/) | Agents ↔ observability backends | Standard span and attribute names ([Chapter 17](./17_production_and_runtime.md)) |

## Coding agents you can run and read

Coding agents are the most mature agents there are, and several of the best are open source. Reading one is the fastest way to see production agent engineering: tool design, permission prompts, sandboxing, context compaction and recovery from errors.

| Project | What it is | Why read it |
|---|---|---|
| [mini-swe-agent](https://github.com/SWE-agent/mini-swe-agent) | A deliberately minimal software-engineering agent from the SWE-agent team, which acts only through bash | The whole loop fits in your head; a baseline for comparing anything fancier |
| [Codex CLI](https://github.com/openai/codex) | OpenAI's coding agent for the terminal | Sandboxing and approval modes in a production tool |
| [Gemini CLI](https://github.com/google-gemini/gemini-cli) | Google's coding agent for the terminal | Built-in tools, MCP support and extensions |
| [OpenHands](https://github.com/OpenHands/OpenHands) | An open platform for coding agents, with a separate [agent SDK](https://github.com/OpenHands/software-agent-sdk) | Agents in containers, event streams, evaluation at scale |
| [Cline](https://github.com/cline/cline) | A coding agent for VS Code, with a command-line version | Plan and act modes, and human approval in an editor |
| [OpenCode](https://www.npmjs.com/package/opencode-ai) | A terminal coding agent that works with many model providers | Provider-agnostic design |
| [Aider](https://github.com/Aider-AI/aider) | An early, influential terminal pair programmer | Repository maps and edit formats; releases have slowed in 2026 |

## Tools, browsers and sandboxes

| Project | What it does | Chapter |
|---|---|---|
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Browser automation for any MCP client, driven by the accessibility tree rather than screenshots | [6](./06_tools_mcp_and_skills.md) |
| [Browser Use](https://github.com/browser-use/browser-use) | A library for agents that operate a web browser | [6](./06_tools_mcp_and_skills.md) |
| [Stagehand](https://github.com/browserbase/stagehand) | Browser automation that mixes code with natural-language steps | [6](./06_tools_mcp_and_skills.md) |
| [E2B](https://github.com/e2b-dev/E2B) | Cloud sandboxes for running agent-written code | [17](./17_production_and_runtime.md) |
| [Composio](https://github.com/ComposioHQ/composio) | Ready-made, authenticated integrations with hundreds of apps | [6](./06_tools_mcp_and_skills.md) |

## Memory and retrieval

| Project | What it does | Chapter |
|---|---|---|
| [Mem0](https://github.com/mem0ai/mem0) | A memory layer that extracts and updates facts from conversations | [7](./07_memory_systems.md) |
| [Graphiti](https://github.com/getzep/graphiti) | Temporal knowledge graphs for agent memory, from Zep | [7](./07_memory_systems.md) |
| [Letta](https://github.com/letta-ai) | Agents that manage their own memory blocks | [7](./07_memory_systems.md) |
| [pgvector](https://github.com/pgvector/pgvector) | Vector search inside PostgreSQL, often the simplest choice | [7](./07_memory_systems.md) |
| [Qdrant](https://github.com/qdrant/qdrant), [Weaviate](https://github.com/weaviate/weaviate), [Chroma](https://github.com/chroma-core/chroma) | Dedicated vector databases with hybrid search | [7](./07_memory_systems.md) |

## Durable execution

| Project | What it does |
|---|---|
| [Temporal](https://github.com/temporalio/temporal) | Workflows whose every step is recorded and replayed after a crash; widely used for long-running agents |
| [Restate](https://github.com/restatedev/restate) | Durable execution and state for services and agents, with a light footprint |
| [DBOS](https://github.com/dbos-inc/dbos-transact-py) | Durable workflows backed by PostgreSQL, as a library |
| [Inngest](https://github.com/inngest/inngest) | Event-driven durable functions and step functions |

[Chapter 17](./17_production_and_runtime.md) explains when you need these and how they relate to the checkpoints in an agent loop.

## Evaluation and observability

| Project | What it does | Chapter |
|---|---|---|
| [Inspect](https://github.com/UKGovernmentBEIS/inspect_ai) | An evaluation framework from the UK AI Security Institute, with agent tasks, sandboxes and a log viewer | [18](./18_evaluation.md) |
| [promptfoo](https://github.com/promptfoo/promptfoo) | Test cases for prompts, agents and red-teaming, run from the command line or CI | [18](./18_evaluation.md) |
| [DeepEval](https://github.com/confident-ai/deepeval) | Unit-test-style LLM evaluation with ready-made metrics | [18](./18_evaluation.md) |
| [Ragas](https://github.com/vibrantlabsai/ragas) | Metrics for retrieval-augmented generation and agents | [18](./18_evaluation.md) |
| [SWE-bench](https://github.com/SWE-bench/SWE-bench) | The harness behind the best-known coding benchmark | [18](./18_evaluation.md) |
| [Langfuse](https://github.com/langfuse/langfuse) | Self-hostable tracing, prompt management and evaluation | [17](./17_production_and_runtime.md) |
| [Arize Phoenix](https://github.com/Arize-ai/phoenix) | OpenTelemetry-based tracing and evaluation | [17](./17_production_and_runtime.md) |
| [OpenLLMetry](https://github.com/traceloop/openllmetry) | OpenTelemetry instrumentation for LLM and agent libraries | [17](./17_production_and_runtime.md) |

## Models and serving

**Open-weight models** have become serious agent models. Families such as OpenAI's gpt-oss, DeepSeek's V3 and R1, Alibaba's Qwen, Moonshot's Kimi and Zhipu's GLM are trained for tool use and long tasks ([Chapter 20](./20_training_agentic_models.md)). You can run them on your own hardware or through many hosting providers.

| Project | What it does |
|---|---|
| [vLLM](https://github.com/vllm-project/vllm) | High-throughput serving with an OpenAI-compatible API and tool-call parsing |
| [SGLang](https://github.com/sgl-project/sglang) | Fast serving with strong prefix caching, which suits agents' repeated prefixes |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | Efficient inference on CPUs, laptops and consumer GPUs |
| [Ollama](https://github.com/ollama/ollama) | One-command local models, with a simple API |
| [Open WebUI](https://github.com/open-webui/open-webui) | A self-hosted chat interface for local and remote models |

> **Warning**: "supports tool calling" is not the same as "works well as an agent". Tool-call formats differ between models and need the right parser in the server, and quality over a long multi-step task varies far more than single-turn benchmarks suggest. Run your own evals ([Chapter 18](./18_evaluation.md)) on the model, the server and the settings you will actually deploy.

## Historical projects worth knowing

Several famous early projects shaped the field but are now quiet. Their ideas live on elsewhere.

| Project | Year | What it showed | Status in December 2026 |
|---|---|---|---|
| AutoGPT and BabyAGI | 2023 | That an LLM in a loop with goals and tools captures the imagination, and how quickly unbounded loops go wrong | AutoGPT became an agent-building platform |
| GPT-Engineer | 2023 | Whole codebases generated from a spec | No release since June 2024 |
| MetaGPT and ChatDev | 2023 | "Software companies" of role-playing agents following set procedures | MetaGPT: no release since March 2025 |
| Open Interpreter | 2023 | A model running code on your own machine, from the terminal | No release since October 2024 |
| SWE-agent | 2024 | The agent-computer interface: tools designed for models matter ([Chapter 6](./06_tools_mcp_and_skills.md)) | Superseded by mini-swe-agent, which its team now recommends |
| OpenAI Swarm | 2024 | Handoffs between lightweight agents, as an educational library | Replaced by the OpenAI Agents SDK |

## How to judge a project

Before you build on an open-source project, check:

| Signal | What to look for | Red flag |
|---|---|---|
| Maintenance | Recent releases; issues and pull requests answered | No release for a year; a "maintenance mode" notice |
| Stability | A 1.0 release, semantic versioning, migration guides | Breaking changes in minor releases; documentation for an older API |
| Governance | A foundation, or several companies contributing | One company that might change direction, licence or pricing |
| Licence | Permissive (MIT, Apache-2.0) or a copyleft licence you can comply with | "Source-available" terms that restrict commercial use |
| Lock-in | Open protocols (MCP, OpenTelemetry); works with several model providers | A proprietary format for tools, traces or state |
| Escape hatch | You can see the prompts and drop down to the raw API | Hidden prompts and control flow you can't override |
| Security | Pinned dependencies, signed releases, a security policy | Unvetted plugins or MCP servers that run with your credentials ([Chapter 19](./19_safety_and_security.md)) |

To check maintenance quickly, look at the project's release history on its package registry (PyPI or npm) or its GitHub releases page. Stars measure attention, not maintenance.

## Learn by reading code

Reading the source of real agents teaches things no tutorial covers: what their tool descriptions actually say, how they handle errors, and when they compact context. A suggested path:

<div class="diagram">
<div class="diagram-title">A reading path through open agent code</div>
<div class="flow">
  <div class="flow-node accent wide">1. A minimal loop <small>mini-swe-agent: the whole agent in a short read</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node green wide">2. This guide's examples <small>the first agent, the orchestrator and the production runtime (Chapters 14, 15 and 17)</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node blue wide">3. A production CLI agent <small>Codex CLI or Gemini CLI: tools, sandboxing, approvals, compaction</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node purple wide">4. An MCP server <small>the reference servers: how real tools are described and secured</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node orange wide">5. Contribute <small>a bug reproduction, a docs fix, an eval case, an example</small></div>
</div>
</div>

Good first contributions to agent projects are rarely new features. A reproducible bug report with a trace, a missing example, a documentation fix or a new evaluation case is welcome almost everywhere, and teaches you the codebase quickly.

## Essential reading

| Resource | Author | Year | Key idea |
|---|---|---|---|
| [ReAct](https://arxiv.org/abs/2210.03629) | Yao et al. | 2022 | Interleave reasoning and acting in one loop |
| [LLM Powered Autonomous Agents](https://lilianweng.github.io/posts/2023-06-23-agent/) | Lilian Weng | 2023 | The classic overview: planning, memory and tool use |
| [Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents) | Anthropic | 2024 | Workflows versus agents; start simple |
| [A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/) | OpenAI | 2025 | Single agents first; manager and decentralised patterns; guardrails |
| [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Anthropic | 2025 | Orchestrator and workers in production, and what it costs |
| [Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents) | Cognition | 2025 | The case for a single thread of context |
| [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) | Anthropic | 2025 | Context as a finite resource |
| [The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/) | Simon Willison | 2025 | Private data + untrusted content + a way out = data theft |
| [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) | Anthropic | 2025 | Feature lists, progress files and one verified increment per session |

## Key takeaways

- Every layer of the agent stack has **strong open-source options**, from frameworks and protocols to evaluation harnesses, inference servers and open-weight models.
- The ecosystem **changes fast**: projects are renamed, change owners or go quiet. Check release history, not stars.
- **Protocols** (MCP, A2A, AG-UI, OpenTelemetry) are the safest things to build on: they outlast any single framework.
- **Read real agents.** Start with a minimal loop, then a production coding agent; their tool descriptions and error handling are the curriculum.
- Judge a project on **maintenance, stability, governance, licence, lock-in, escape hatches and security** before you depend on it.

## What's Next

You now know the concepts, the craft and the ecosystem. The last chapter turns to careers: the roles that build agents, the skills they need, and how to show your work.

**Next: [Chapter 22 — Career Guide →](./22_career_guide.md)**

---

[← Previous: Chapter 20 — How Agentic Models Are Trained](./20_training_agentic_models.md) · [Next: Chapter 22 — Career Guide →](./22_career_guide.md)

*Last updated: December 2026*
