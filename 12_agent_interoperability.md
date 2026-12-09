[← Back to Table of Contents](./README.md)

# Chapter 12 — Agent Interoperability

Until now, every agent in this guide lived inside one system that one team built. Real deployments are messier. Your agent needs tools that another company wrote, it may delegate work to an agent from a different vendor, it has to stream progress to a web front end, run inside whichever editor a developer prefers, and read the conventions of a repository it has never seen.

Every pairing done ad hoc gives the classic **N × M problem**: N agents times M integrations, each built by hand. Open protocols turn that into N + M: each side implements the protocol once. This chapter maps the protocols that matter in 2026, what each one connects, and how to choose between them.

## The interoperability stack

Each protocol connects an agent to one kind of counterpart. Read the stack below as "an agent talks to…":

<div class="diagram">
<div class="diagram-title">What each protocol connects</div>
<div class="layer-stack">
  <div class="layer accent">🧰 Tools &amp; data → <b>MCP</b> <small>Model Context Protocol</small></div>
  <div class="layer purple">🤝 Other agents → <b>A2A</b> <small>Agent2Agent protocol</small></div>
  <div class="layer blue">🖥️ The user's app → <b>AG-UI</b> <small>Agent–User Interaction protocol</small></div>
  <div class="layer green">✏️ Code editors → <b>Agent Client Protocol</b> <small>often shortened to ACP</small></div>
  <div class="layer orange">📁 Repositories → <b>AGENTS.md</b> <small>plus Agent Skills for reusable know-how</small></div>
  <div class="layer yellow">🌐 Websites → <b>llms.txt</b> <small>a proposed convention</small></div>
  <div class="layer pink">💳 Merchants &amp; payments → <b>AP2</b>, <b>Agentic Commerce Protocol</b></div>
</div>
</div>

> **Warning**: **"ACP" names three different things.** The *Agent Client Protocol* connects agents to editors (this chapter). The *Agentic Commerce Protocol* is OpenAI and Stripe's checkout protocol (also this chapter). IBM's *Agent Communication Protocol* was an agent-to-agent protocol that merged into A2A in 2025. Always expand the acronym the first time you use it.

## How the standards arrived

<div class="diagram">
<div class="diagram-title">Two years from zero to a shared stack</div>
<div class="timeline">
  <div class="timeline-item">
    <div class="timeline-year">Nov 2024</div>
    <div class="timeline-title">Anthropic open-sources MCP</div>
    <div class="timeline-desc">One protocol for connecting models to tools, resources and prompts.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">Apr–Jun 2025</div>
    <div class="timeline-title">Google announces A2A, then moves it to the Linux Foundation</div>
    <div class="timeline-desc">Agent-to-agent delegation between opaque agents from different vendors.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2025</div>
    <div class="timeline-title">The edges fill in</div>
    <div class="timeline-desc">AG-UI for front ends, the Agent Client Protocol for editors, AGENTS.md for repositories, AP2 and the Agentic Commerce Protocol for payments.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">Dec 2025</div>
    <div class="timeline-title">The Agentic AI Foundation (AAIF) forms</div>
    <div class="timeline-desc">A Linux Foundation body, launched with MCP (from Anthropic), goose (from Block) and AGENTS.md (from OpenAI).</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">Early 2026</div>
    <div class="timeline-title">A2A reaches v1.0</div>
    <div class="timeline-desc">A stable specification with JSON-RPC, gRPC and REST bindings.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">Jul 2026</div>
    <div class="timeline-title">MCP goes stateless</div>
    <div class="timeline-desc">The 2026-07-28 revision drops sessions and the handshake.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">Aug 2026</div>
    <div class="timeline-title">A2A joins the AAIF</div>
    <div class="timeline-desc">The two main agent protocols now sit under one neutral foundation.</div>
  </div>
</div>
</div>

Neutral governance matters more than it sounds. Companies hesitate to build on a protocol a competitor controls. Moving MCP, AGENTS.md and A2A into a vendor-neutral foundation is what let rival labs, clouds and tool makers all ship support for them.

## MCP: agents ↔ tools

[Chapter 6](./06_tools_mcp_and_skills.md) covers MCP from a tool builder's point of view. Here is the short version. An **MCP server** exposes *tools* (functions the model can call), *resources* (data the application can read) and *prompts* (reusable templates). An **MCP client**, inside an agent or chat app, discovers what a server offers and calls it over JSON-RPC, either locally over stdio or remotely over HTTP. Write the server once, and every MCP-capable agent can use it.

### The 2026-07-28 revision: MCP goes stateless

The original MCP was **stateful**. A client opened a session with an `initialize` handshake, the server remembered what the client supported, and later requests carried a session ID. That works fine for a local server on your laptop. It is a poor fit for remote servers behind a load balancer, where the next request may land on a different machine that has never heard of your session. Operators had to add sticky routing or a shared session store just to keep the protocol happy.

The 2026-07-28 revision removed that state from the core protocol:

<div class="diagram">
<div class="diagram-title">Before and after the stateless revision</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">Stateful (until mid-2026)</div>
    <ul>
      <li><code>initialize</code> handshake opens a session</li>
      <li>Server remembers client capabilities</li>
      <li>Every request carries a session ID header</li>
      <li>Requests must reach the server instance that holds the session</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">Stateless (2026-07-28)</div>
    <ul>
      <li>No handshake and no protocol-level sessions</li>
      <li>Each request carries its own protocol version and client capabilities</li>
      <li>Any server instance can answer any request</li>
      <li>Scales like an ordinary HTTP API: serverless, edge, plain load balancers</li>
    </ul>
  </div>
</div>
</div>

A few other changes came with it:

- **Multi-step interactions became explicit.** When a server needs something from the user mid-call, such as a confirmation, it returns an *input required* result, and the client retries with the answer. The server no longer has to hold a connection open (see *elicitation* in [Chapter 6](./06_tools_mcp_and_skills.md)).
- **Long-running work moved to an extension.** Tasks that take minutes or hours (a build, a batch job) are handled by an official *tasks* extension, which the client polls, rather than by the core protocol.
- **A formal extensions mechanism** lets clients and servers advertise optional features. *MCP Apps*, which let a server ship an interactive UI that a chat client renders inline, is one of the official extensions.
- **Roots, sampling and logging were deprecated.** Deprecated features stay callable for a transition period before removal.

> **Remember**: stateless *protocol* does not mean stateless *application*. A server can still keep state, such as a shopping cart or a database transaction. It just has to key that state on something in the request (a resource ID, an auth token) rather than on a protocol session. Older clients and servers are not guaranteed to work with 2026-07-28 ones, so check what your SDK version speaks.

## A2A: agents ↔ agents

MCP treats the thing on the other end as a **tool**: transparent, with a schema, called with arguments and answering quickly. Sometimes the thing on the other end is another **agent**: it has its own model, tools and judgment, may take hours, may ask clarifying questions, and its owner does not want to expose how it works. **A2A** (Agent2Agent) is the protocol for that case. Each agent stays a black box; they exchange goals, messages and results, not internals.

### Discovery: the Agent Card

An A2A agent advertises itself with an **Agent Card**: a JSON document, conventionally served at `/.well-known/agent-card.json`, that says who it is, what it can do, where to reach it and how to authenticate. A client agent reads the card to decide whether, and how, to delegate. Here is an abridged card (v1.0 has more fields, and field names vary slightly between versions):

```json
{
  "name": "Travel Booking Agent",
  "description": "Searches and books flights and hotels within a traveller's policy.",
  "version": "2.3.0",
  "supportedInterfaces": [
    { "url": "https://agents.example.com/a2a/travel", "protocolBinding": "JSONRPC" }
  ],
  "capabilities": { "streaming": true, "pushNotifications": true },
  "defaultInputModes": ["text/plain", "application/json"],
  "defaultOutputModes": ["text/plain", "application/json"],
  "skills": [
    {
      "id": "book-trip",
      "name": "Book a trip",
      "description": "Find and book flights and a hotel for given dates, city and budget.",
      "tags": ["travel", "booking"],
      "examples": ["Book me two nights in Lisbon next week under $600"]
    }
  ],
  "securitySchemes": { "oauth": { "type": "oauth2" } }
}
```

A card describes **skills** in natural language rather than strict function signatures. That is deliberate: you delegate a goal to an agent, you don't call a function.

### Tasks, messages and artifacts

Work in A2A is organised around a **task** with a lifecycle. The client sends a **message** (made of *parts*: text, files or structured data). The remote agent creates a task and works on it. It can stream status updates, pause to ask for more input, and finally return **artifacts**, the outputs. Long jobs can report back through push notifications instead of keeping a connection open.

<div class="diagram">
<div class="diagram-title">An A2A task's lifecycle (simplified)</div>
<div class="flow">
  <div class="flow-node blue">📨 submitted <small>client sends a message</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-node purple">⚙️ working <small>status updates stream back</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">may pause to ask, then resume</div>
  <div class="flow-node orange">❓ input-required <small>the remote agent asks; the client answers and work resumes</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-h">
    <div class="flow-node green">✅ completed <small>artifacts returned</small></div>
    <div class="flow-node red">✖ failed / canceled / rejected</div>
  </div>
</div>
</div>

Version 1.0 defines the same operations over three bindings: **JSON-RPC**, **gRPC** and **REST**. Pick whichever fits your infrastructure.

### MCP or A2A?

<div class="diagram">
<div class="diagram-title">Tool or agent?</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">🧰 Use MCP when…</div>
    <ul>
      <li>The capability fits a function signature</li>
      <li>You want the caller's model to decide every step</li>
      <li>Calls are short and stateless</li>
      <li>Examples: query a database, search docs, create a ticket</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🤝 Use A2A when…</div>
    <ul>
      <li>You are delegating a goal, not calling a function</li>
      <li>The other side reasons, plans and uses its own tools</li>
      <li>Work is long-running, may need clarification, or crosses an organisational boundary</li>
      <li>Examples: a supplier's procurement agent, a partner's claims agent</li>
    </ul>
  </div>
</div>
</div>

They compose rather than compete. A common enterprise shape is an orchestrator that uses MCP for its own tools and A2A to delegate to specialist agents that other teams run, each of which uses MCP internally. The line also blurs at the edges: you can wrap an agent as an MCP tool, and MCP's tasks extension handles long-running work. As a rule of thumb, if you would write *"call X with these arguments"*, it is a tool; if you would write *"ask X to take care of this"*, it is an agent.

> **Rule of thumb**: inside one system you control, you rarely need A2A. Subagents and plain function calls are simpler ([Chapter 9](./09_multi_agent_systems.md)). A2A earns its keep at **trust boundaries**: between teams, companies or vendors that won't share code, prompts or credentials.

## AG-UI: agents ↔ user interfaces

A chat box that shows the final answer is easy. A good agent UI is harder: it streams text as it is generated, shows which tool is running, renders intermediate state (a plan, a draft, a table), and lets the user approve or redirect mid-run. Every agent framework used to invent its own wire format for this, so front ends were tied to one back end.

**AG-UI** (the Agent–User Interaction protocol, started by the CopilotKit team in 2025) standardises that channel as a stream of typed **events** from the agent back end to the front end, with user input flowing the other way. The event types fall into a few families:

| Family | Examples | What the UI does with it |
|---|---|---|
| **Lifecycle** | run started, run finished, run error | Show a spinner, a done state or an error |
| **Text** | message start, content chunk, message end | Stream the answer token by token |
| **Tool calls** | tool call start, arguments, end | Show "Searching flights…" with live arguments |
| **State** | state snapshot, state delta | Keep a shared object (a plan, a form, a document) in sync |

Any AG-UI front end can then sit on top of any AG-UI back end, whichever framework built the agent. The *state* events matter most: they turn the UI from a transcript into a **shared workspace** that both the user and the agent edit, which is where human-in-the-loop control actually happens ([Chapter 16](./16_agentic_design_patterns.md)).

## Agent Client Protocol: agents ↔ editors

Coding agents had the same N × M problem with editors: each agent needed a plugin for each IDE. The **Agent Client Protocol**, introduced by Zed in August 2025 and since co-developed with JetBrains, borrows the idea of the Language Server Protocol. The editor launches the agent as a subprocess and talks to it over JSON-RPC. The agent asks the editor to read files, show diffs and request permission; the editor shows the conversation and the proposed edits. Any compliant agent then runs inside any compliant editor, and a shared agent registry lets users install agents from inside the IDE.

## AGENTS.md: agents ↔ repositories

When a coding agent opens an unfamiliar repository, it needs the same orientation a new teammate needs: how to build, how to run the tests, which conventions to follow, what not to touch. **AGENTS.md** is a plain markdown file at the repository root that says exactly that. It is "a README for agents": no schema, just clear instructions. It started at OpenAI in 2025, is supported by most coding agents, and was one of the AAIF's founding projects.

```markdown
# AGENTS.md

## Setup
- Install dependencies: `pnpm install`
- Start the dev server: `pnpm dev`

## Testing
- Run `pnpm test` before every commit; all tests must pass.
- For a single package: `pnpm --filter <name> test`

## Conventions
- TypeScript strict mode. No `any` without a comment explaining why.
- Database changes go through a migration in `db/migrations/`; never edit old migrations.

## Boundaries
- Never commit secrets or `.env` files.
- Don't modify generated files in `src/gen/`; run `pnpm codegen` instead.
```

In a monorepo you can put an AGENTS.md in each package; agents use the nearest one to the file they are editing. Some tools also read their own file name, such as Claude Code's `CLAUDE.md`. A common pattern is to keep the real content in `AGENTS.md` and have the tool-specific file point to it, so instructions don't drift apart.

> **Tip**: write AGENTS.md for the *right altitude* ([Chapter 5](./05_context_engineering.md)): commands and rules the agent cannot easily discover, not a copy of your README. Every line costs context on every task, so keep it short and keep it true.

**Agent Skills** complement AGENTS.md. Where AGENTS.md describes *this repository*, a skill packages *reusable know-how* (instructions, scripts and resources in a folder with a `SKILL.md`) that an agent loads only when a task needs it. Anthropic published the format as an open specification, and other agents have adopted it. [Chapter 6](./06_tools_mcp_and_skills.md) covers skills in depth.

## llms.txt: agents ↔ websites

Web pages are built for human eyes: navigation, scripts, cookie banners and ads. An agent reading your documentation wastes most of its context on that clutter. **llms.txt**, proposed by Jeremy Howard in 2024, is a markdown file at a site's root (`/llms.txt`) with a short summary of the site and a curated list of links to clean, markdown versions of the important pages:

```markdown
# Acme Payments API

> REST API for card payments, refunds and payouts. All amounts are in minor units.

## Docs
- [Quickstart](https://docs.acme.dev/quickstart.md): make a first payment in five minutes
- [Authentication](https://docs.acme.dev/auth.md): API keys, scopes and rotation
- [Errors](https://docs.acme.dev/errors.md): every error code and how to handle it

## Optional
- [Changelog](https://docs.acme.dev/changelog.md)
```

It is a proposal, not a ratified standard, and search crawlers don't generally rely on it. Its real value is for **agents that fetch documentation on demand**: coding agents, IDE assistants and research agents doing just-in-time retrieval. Many documentation platforms now generate an `llms.txt` (and sometimes a full-text `llms-full.txt`) automatically.

## Agent payments: agents ↔ merchants

Letting an agent spend money raises questions that a credit-card form never had to answer. Did the user really authorise *this* purchase? Was the agent tricked? Who is liable if it buys the wrong thing? Two families of protocol emerged in 2025, working at different layers:

- **AP2 (Agent Payments Protocol)**, from Google, focuses on **authorisation**. The user's intent is captured as cryptographically signed **mandates**. An *Intent Mandate* records what the user asked for and its limits ("a pair of running shoes under $120"). A *Cart Mandate* locks in the exact items and price the user (or, for pre-approved tasks, the rules) agreed to. The chain from intent to cart to payment gives a non-repudiable audit trail. AP2 is designed to run as an extension of A2A and MCP.
- **The Agentic Commerce Protocol**, from OpenAI and Stripe, focuses on the **merchant integration and checkout**: how an agent passes an order to a merchant, and how payment credentials are shared through scoped, single-use tokens so the agent never sees raw card numbers. It launched alongside instant checkout in ChatGPT.

Both are young, and their scope is still shifting. The durable ideas are worth knowing even if the names change: **bind every payment to verifiable user intent**, **give agents scoped, revocable payment tokens rather than real credentials**, and **keep an audit trail** of who authorised what.

## Interoperability is an attack surface

Every protocol in this chapter lets someone else's text into your agent's context: tool descriptions, Agent Cards, task results, repository instructions, web pages. Treat all of it as **untrusted input**:

| Risk | What happens | Defence |
|---|---|---|
| **Tool poisoning** | Malicious instructions hidden in an MCP tool's description | Review and pin servers; show users full tool descriptions |
| **Rug pull** | A server you approved later changes its tools | Pin versions; alert on changed tool definitions |
| **Spoofed agents** | A fake Agent Card impersonates a trusted agent | Authenticate both ends; verify cards come from expected domains |
| **Poisoned results** | A remote agent's artifact contains injected instructions | Treat outputs as data; keep the lethal trifecta in check |
| **Hostile repository** | An AGENTS.md or README in a cloned repo tells the agent to exfiltrate secrets | Sandbox coding agents; no secrets inside the sandbox |

[Chapter 19](./19_safety_and_security.md) covers these defences in depth, and shows why an agent that can read untrusted content, touch private data and send data out is the combination to avoid.

## Choosing a protocol

| You need to… | Use |
|---|---|
| Give your agent access to a database, API or SaaS tool | **MCP** server |
| Let any agent use a tool *you* build | Publish an **MCP** server |
| Delegate a goal to an agent another team or company runs | **A2A** |
| Stream an agent's progress and state into your web app | **AG-UI** |
| Run your coding agent inside several editors | **Agent Client Protocol** |
| Tell coding agents how to work in your repository | **AGENTS.md** |
| Package reusable procedures an agent loads on demand | **Agent Skills** |
| Make your documentation easy for agents to read | **llms.txt** plus markdown pages |
| Let an agent make purchases with verifiable consent | **AP2** / **Agentic Commerce Protocol** |

## Key takeaways

- Open protocols turn the N × M integration problem into N + M. Each one connects an agent to one kind of counterpart.
- **MCP** connects agents to tools. Its 2026-07-28 revision made the protocol **stateless**, so remote servers scale like ordinary web services; long-running tasks and UI apps live in extensions.
- **A2A** connects opaque agents across trust boundaries: discovery through **Agent Cards**, then **tasks** with a lifecycle, messages and artifacts.
- **AG-UI** (agents ↔ front ends), the **Agent Client Protocol** (agents ↔ editors), **AGENTS.md** (agents ↔ repositories) and **llms.txt** (agents ↔ websites) fill in the edges.
- Agent payment protocols bind purchases to **signed user intent** and **scoped tokens**.
- The **Agentic AI Foundation** gives the main standards neutral governance, which is what lets competitors adopt them.
- Everything that crosses a protocol boundary is untrusted input.

## What's Next

That completes the tour of multi-agent systems. Part 4 turns to building: the frameworks and SDKs that package these ideas, starting with how they compare.

**Next: [Chapter 13 — Agentic Frameworks & SDKs →](./13_agentic_frameworks.md)**

---

[← Previous: Chapter 11 — Agent Swarms](./11_agent_swarms.md) · [Next: Chapter 13 — Agentic Frameworks & SDKs →](./13_agentic_frameworks.md)

*Last updated: December 2026*
