[← Back to Table of Contents](./README.md)

# Chapter 13 — Agentic Frameworks & SDKs

In Chapter 4 you wrote an agent loop in about fifty lines. So why do frameworks exist? Because the loop is the easy part. Production agents also need streaming, retries, state that survives a crash, human approval steps, tracing, sub-agents, memory, MCP and agent-to-agent connections, guardrails, and a way to deploy and scale. A framework is a bet that someone else has built those parts well.

This chapter maps the 2026 landscape, shows the *same* agent in seven frameworks so you can compare them directly, and gives you criteria for choosing, including when to use none.

## Four layers of tooling

"Agent framework" covers very different things. It helps to sort them into layers:

<div class="diagram">
<div class="diagram-title">The agent tooling stack</div>
<div class="layer-stack">
  <div class="layer orange">☁️ Managed runtimes <small>Hosted infrastructure to deploy, scale, secure and observe agents: AWS Bedrock AgentCore, Google Vertex AI Agent Engine, Microsoft Foundry Agent Service, and model providers' hosted agent APIs.</small></div>
  <div class="layer purple">🧠 Agent harness SDKs <small>A complete, opinionated agent with built-in tools, context management, sub-agents and permissions: Claude Agent SDK, LangChain Deep Agents.</small></div>
  <div class="layer blue">🕸️ Orchestration frameworks <small>Graphs, workflows and multi-agent patterns with durable state: LangGraph, Microsoft Agent Framework, Google ADK, CrewAI.</small></div>
  <div class="layer green">🧩 Agent libraries <small>A thin, typed layer over the loop and tools: OpenAI Agents SDK, Pydantic AI, Strands Agents, smolagents, Vercel AI SDK.</small></div>
  <div class="layer accent">🔌 Model APIs <small>The raw loop you wrote in Chapter 4: messages, tools, structured outputs, streaming.</small></div>
</div>
</div>

The boundaries blur: most libraries have added workflows, and most orchestration frameworks ship a prebuilt agent. But the layers tell you what kind of help you are getting. A **library** saves you boilerplate. An **orchestration framework** gives you control flow and durability. A **harness** gives you a finished, well-tuned agent you configure rather than build.

## The landscape

| Framework | From | Languages | Models | Signature features |
|---|---|---|---|---|
| **Claude Agent SDK** | Anthropic | Python, TypeScript | Claude (via Anthropic, Bedrock, Vertex AI, Foundry) | The harness behind Claude Code: built-in file, shell and web tools, sub-agents, hooks, skills, permissions, sessions, automatic compaction |
| **OpenAI Agents SDK** | OpenAI | Python, TypeScript | OpenAI natively; others via adapters | Agents, tools, handoffs, guardrails, sessions, built-in tracing, voice and realtime agents. Successor to Swarm |
| **Google ADK** | Google | Python, TypeScript, Go, Java | Gemini-first; others via LiteLLM | LLM agents plus workflow agents (sequential, parallel, loop) and graph workflows, multi-agent hierarchies, native A2A |
| **Microsoft Agent Framework** | Microsoft | Python, .NET | Many providers | Successor to AutoGen and Semantic Kernel (1.0 in April 2026): agents, graph-based workflows, checkpointing, MCP, A2A and AG-UI |
| **LangGraph / LangChain** | LangChain | Python, TypeScript | Any | Stateful graphs with checkpointing, interrupts and durable execution. `create_agent` with middleware; Deep Agents harness |
| **CrewAI** | CrewAI | Python | Any | Role-based "crews" (role, goal, backstory, tasks) plus deterministic Flows |
| **Pydantic AI** | Pydantic | Python | Any | Type-safe agents, validated structured outputs, dependency injection, durable-execution integrations |
| **Strands Agents** | AWS | Python, TypeScript | Bedrock by default; many others | Model-driven: a prompt plus tools, with MCP and multi-agent patterns built in |
| **smolagents** | Hugging Face | Python | Any | Minimal; `CodeAgent` acts by writing Python (Chapter 6) |
| **Vercel AI SDK, Mastra** | Vercel, Mastra | TypeScript | Any | Web-first: streaming UIs, agents, workflows and memory for TypeScript apps |

## The same agent, seven ways

The fastest way to understand a framework is to build the same small thing in each. Here is a support agent with one tool that looks up a customer's orders. Every example reads its model ID from the `AGENT_MODEL` environment variable and imports the same helper:

```python
ORDERS = {"ana@example.com": "A-1042 | 2026-11-30 | shipped | $42.00"}


def lookup_orders(email: str) -> str:
    return ORDERS.get(email.strip().lower(), f"No customer with email {email}.")
```

### Claude Agent SDK

The agent is the Claude Code harness. Custom tools are served from an in-process MCP server, and you choose which built-in tools to keep:

```python
import asyncio
import os

from claude_agent_sdk import ClaudeAgentOptions, ResultMessage, create_sdk_mcp_server, query, tool

from shop import lookup_orders


@tool("find_orders", "Look up a customer's recent orders by email.", {"email": str})
async def find_orders(args):
    return {"content": [{"type": "text", "text": lookup_orders(args["email"])}]}


options = ClaudeAgentOptions(
    model=os.environ["AGENT_MODEL"],
    system_prompt="You are Acme's support agent. Look orders up before answering.",
    mcp_servers={"shop": create_sdk_mcp_server("shop", tools=[find_orders])},
    tools=[],                                  # no built-in file or shell tools
    allowed_tools=["mcp__shop__find_orders"],  # run this tool without asking
    max_turns=10,
)


async def main():
    async for message in query(prompt="Where is my order? I'm ana@example.com", options=options):
        if isinstance(message, ResultMessage):
            print(message.result)


if __name__ == "__main__":
    asyncio.run(main())
```

### OpenAI Agents SDK

A decorator turns a typed function into a tool, using the docstring as its description. `Runner` drives the loop:

```python
import os

from agents import Agent, Runner, function_tool

from shop import lookup_orders


@function_tool
def find_orders(email: str) -> str:
    """Look up a customer's recent orders by email."""
    return lookup_orders(email)


agent = Agent(
    name="Support",
    instructions="You are Acme's support agent. Look orders up before answering.",
    model=os.environ["AGENT_MODEL"],
    tools=[find_orders],
)

if __name__ == "__main__":
    result = Runner.run_sync(agent, "Where is my order? I'm ana@example.com", max_turns=10)
    print(result.final_output)
```

### Google ADK

Plain functions become tools. A runner manages sessions; `run_debug` is the quickest way to try an agent:

```python
import asyncio
import os

from google.adk.agents import Agent
from google.adk.runners import InMemoryRunner

from shop import lookup_orders


def find_orders(email: str) -> str:
    """Look up a customer's recent orders by email."""
    return lookup_orders(email)


agent = Agent(
    name="support",
    model=os.environ["AGENT_MODEL"],
    instruction="You are Acme's support agent. Look orders up before answering.",
    tools=[find_orders],
)

if __name__ == "__main__":
    runner = InMemoryRunner(agent=agent)
    asyncio.run(runner.run_debug("Where is my order? I'm ana@example.com"))
```

### Microsoft Agent Framework

A chat client for your provider, plus instructions and tools:

```python
import asyncio
import os

from agent_framework import Agent, tool
from agent_framework.anthropic import AnthropicClient  # OpenAI, Azure and other clients too

from shop import lookup_orders


@tool
def find_orders(email: str) -> str:
    """Look up a customer's recent orders by email."""
    return lookup_orders(email)


agent = Agent(
    AnthropicClient(model=os.environ["AGENT_MODEL"]),
    instructions="You are Acme's support agent. Look orders up before answering.",
    tools=[find_orders],
)


async def main():
    result = await agent.run("Where is my order? I'm ana@example.com")
    print(result.text)


if __name__ == "__main__":
    asyncio.run(main())
```

### LangChain (on LangGraph)

`create_agent` builds a LangGraph graph with a model node and a tools node. Middleware adds summarisation, human approval, PII handling and more:

```python
import os

from langchain.agents import create_agent

from shop import lookup_orders


def find_orders(email: str) -> str:
    """Look up a customer's recent orders by email."""
    return lookup_orders(email)


agent = create_agent(
    model=os.environ["AGENT_MODEL"],  # "provider:model", e.g. "anthropic:<model id>"
    tools=[find_orders],
    system_prompt="You are Acme's support agent. Look orders up before answering.",
)

if __name__ == "__main__":
    question = {"role": "user", "content": "Where is my order? I'm ana@example.com"}
    result = agent.invoke({"messages": [question]})
    print(result["messages"][-1].content)
```

### Pydantic AI

Tools register on the agent. Outputs can be typed with Pydantic models, and a built-in test model lets you run the agent offline in unit tests:

```python
import os

from pydantic_ai import Agent

from shop import lookup_orders

agent = Agent(
    os.environ["AGENT_MODEL"],  # "provider:model", e.g. "anthropic:<model id>"
    instructions="You are Acme's support agent. Look orders up before answering.",
)


@agent.tool_plain
def find_orders(email: str) -> str:
    """Look up a customer's recent orders by email."""
    return lookup_orders(email)


if __name__ == "__main__":
    print(agent.run_sync("Where is my order? I'm ana@example.com").output)
```

### Strands Agents

The most minimal API: the agent is callable.

```python
import os

from strands import Agent, tool

from shop import lookup_orders


@tool
def find_orders(email: str) -> str:
    """Look up a customer's recent orders by email."""
    return lookup_orders(email)


agent = Agent(
    model=os.environ["AGENT_MODEL"],  # a model ID for the default provider (Amazon Bedrock)
    system_prompt="You are Acme's support agent. Look orders up before answering.",
    tools=[find_orders],
)

if __name__ == "__main__":
    print(agent("Where is my order? I'm ana@example.com"))
```

> **Key idea**: look at how *similar* these are. Every framework has converged on the same core: typed functions as tools, instructions, a model, and a loop. The differences that matter are elsewhere: state, durability, multi-agent control, human-in-the-loop, observability and deployment.

## What actually differs

| Concern | What to look for |
|---|---|
| **Control flow** | Can you mix model-driven loops with deterministic steps? Graphs (LangGraph, Agent Framework, ADK) make workflows explicit; libraries leave that to your code. |
| **State and durability** | Does a run survive a crash, a deploy or a three-day wait for approval? Look for checkpointing and resumable execution. |
| **Human-in-the-loop** | Can the agent pause for approval and resume later, possibly in another process? |
| **Multi-agent primitives** | Agent-as-tool, handoffs, workflows, group chats: which does it support, and can you see and control what each agent gets? |
| **Context management** | Compaction, clearing old tool results, sub-agents, memory. Harness SDKs do the most here; thin libraries the least. |
| **Guardrails and hooks** | Where can your code intercept input, output and tool calls? (Chapter 6 covers hooks.) |
| **Observability** | Built-in tracing, OpenTelemetry export, and integrations with tracing tools (Chapter 17). |
| **Protocols** | MCP for tools, A2A for agents, AG-UI for front ends (Chapter 12). |
| **Model freedom** | Can you switch providers, or mix a strong planner with cheaper workers? |
| **Escape hatches** | When the abstraction doesn't fit, can you drop to raw API calls without rewriting everything? |

## Frameworks change fast

The agent tooling landscape has had a lot of turnover:

- OpenAI's experimental **Swarm** (2024) was replaced by the Agents SDK (March 2025).
- Anthropic's **Claude Code SDK** was renamed the Claude Agent SDK in September 2025, reflecting use well beyond coding.
- LangChain 1.0 (October 2025) replaced LangGraph's `create_react_agent` with `create_agent` and middleware.
- **AutoGen** and **Semantic Kernel** were merged into the Microsoft Agent Framework; AutoGen is now in maintenance mode.
- OpenAI's visual **Agent Builder**, launched with AgentKit in October 2025, was shut down at the end of November 2026, with OpenAI pointing builders to the Agents SDK.

The lesson isn't "avoid frameworks". It is to **keep your valuable assets portable**: prompts, tool implementations, evaluation sets and business logic. Expose tools over MCP where you can, keep tool functions free of framework imports, and keep your evals runnable against any implementation. Then changing framework is a week of work, not a rewrite.

> **Warning**: be suspicious of framework abstractions that hide the prompt or the context from you. When an agent misbehaves, the first question is always "what exactly did the model see?" If your framework makes that hard to answer, debugging will be slow.

## Choosing

<div class="diagram">
<div class="diagram-title">A decision guide</div>
<div class="diagram-grid cols-2">
  <div class="diagram-card accent">
    <div class="card-icon">✍️</div>
    <div class="card-title">No framework</div>
    <div class="card-desc">Learning; a single agent with a few tools; strict latency or cost needs; you want to see every token. The model API plus Chapter 4's loop.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🧠</div>
    <div class="card-title">A harness SDK</div>
    <div class="card-desc">Agents that work in files, shells, codebases or documents for many steps. You get a tuned agent with compaction, sub-agents and permissions on day one.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🧩</div>
    <div class="card-title">A library</div>
    <div class="card-desc">Product features with tools and structured outputs, where you want typing, tracing and handoffs without a big runtime.</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">🕸️</div>
    <div class="card-title">An orchestration framework</div>
    <div class="card-desc">Long-running, multi-step or multi-agent processes that need durable state, approvals and explicit control flow.</div>
  </div>
</div>
</div>

Then let your platform break ties. Teams on .NET or Azure tend toward Microsoft Agent Framework, Google Cloud teams toward ADK, AWS teams toward Strands and AgentCore, TypeScript web teams toward the Vercel AI SDK or Mastra, and teams committed to one model provider toward that provider's SDK.

> **Rule of thumb**: prototype the agent with the thinnest tool that works, write evals, and only adopt a heavier framework when you can name the problem it solves for you.

## Key takeaways

- Frameworks come in layers: model APIs, libraries, orchestration frameworks, harness SDKs and managed runtimes. Know which kind of help you need.
- The core API has converged: typed functions as tools, instructions, a model, a loop. Compare frameworks on state, durability, human-in-the-loop, multi-agent control, observability, protocols and escape hatches.
- Harness SDKs such as the Claude Agent SDK give you a complete, tuned agent; orchestration frameworks such as LangGraph, Microsoft Agent Framework and ADK give you explicit, durable control flow.
- The landscape changes quickly. Keep prompts, tools and evals portable, and expose tools over MCP.
- Start thin, measure, and adopt more framework only when it removes a real problem.

## What's Next

Time to build. In the next chapter you will build a complete agent from scratch, step by step, and then see the same agent in a framework.

**Next: [Chapter 14 — Build Your First Agent →](./14_build_your_first_agent.md)**

---

[← Previous: Chapter 12 — Agent Interoperability](./12_agent_interoperability.md) · [Next: Chapter 14 — Build Your First Agent →](./14_build_your_first_agent.md)

*Last updated: December 2026*
