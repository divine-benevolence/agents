[← Back to Table of Contents](./README.md)

# Chapter 6 — Tools, MCP & Skills

A model on its own can only produce text. **Tools** are how an agent reads the world and changes it: searching, reading files, running code, calling APIs, clicking through a website. The model decides *which* tool to use and *with what arguments*; your harness does the work and reports back.

This chapter covers the whole capability layer of a modern agent: how function calling works, how to design tools a model can use well, what to do when you have hundreds of them, why agents increasingly act by writing code, how computer use works, and the three packaging mechanisms that now dominate: **MCP** for connecting tools, **Agent Skills** for packaging know-how, and **hooks** for rules that must always hold.

<div class="diagram">
<div class="diagram-title">The capability layer of an agent</div>
<div class="layer-stack">
  <div class="layer red">🪝 Hooks <small>Deterministic code at lifecycle events: block, check, format, log. Runs every time.</small></div>
  <div class="layer purple">📦 Agent Skills <small>Folders of instructions and scripts, loaded only when a task needs them.</small></div>
  <div class="layer blue">🔌 MCP servers <small>A standard plug that brings tools and data from any system into any agent.</small></div>
  <div class="layer green">🧰 Tools <small>Functions the model can call: name, description, input schema.</small></div>
  <div class="layer accent">🧠 Model <small>Decides which tool to call, with what arguments, and when to stop.</small></div>
</div>
</div>

## How function calling works

**Function calling** (also called *tool use* or *tool calling*) is the model's ability to answer with a structured request instead of prose: a tool name plus JSON arguments. The model never runs anything itself. It *asks*, and your code decides what happens.

<div class="diagram">
<div class="diagram-title">One tool call, end to end</div>
<div class="flow">
  <div class="flow-node blue wide">1 · You send tool definitions <small>with the request: name, description and a JSON Schema for the inputs</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-node purple wide">2 · The model asks for a call <small>find_orders({"email": "ana@example.com", "limit": 3}), stop reason <code>tool_use</code></small></div>
  <div class="flow-arrow"></div>
  <div class="flow-node orange wide">3 · Your harness runs it <small>validate, check permissions, execute, log, truncate</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-node green wide">4 · You send back the result <small>a <code>tool_result</code> linked to the call's id, then call the model again</small></div>
</div>
</div>

> **Key idea**: the model only ever *proposes* actions. Everything that actually happens runs through your code. That is where validation, permissions, timeouts and logging belong, and it is why the harness, not the model, is responsible for safety.

This is the loop from [Chapter 4](./04_the_agent_loop.md), seen from the tool's side. Every major model API works this way. The field names differ slightly (Anthropic calls the schema `input_schema`; OpenAI calls it `parameters`), but the shape is the same.

### Anatomy of a tool definition

A tool is described to the model by three things. The **tool schema** is all the model knows about your function, so every word in it matters.

```json
{
  "name": "find_orders",
  "description": "Look up a customer's orders by email. Returns up to `limit` orders, newest first, one per line as 'order_id | date | status | total'. Use it before answering any question about a specific order.",
  "strict": true,
  "input_schema": {
    "type": "object",
    "properties": {
      "email": {"type": "string", "description": "Customer email, e.g. ana@example.com"},
      "limit": {"type": "integer", "description": "How many orders to return, 1 to 20."}
    },
    "required": ["email", "limit"],
    "additionalProperties": false
  }
}
```

- **The name** says what the tool does. `find_orders` beats `orders` or `query_db_v2`.
- **The description is a prompt.** Say what the tool does, what it returns and in what format, and *when to use it*. Most tool-selection mistakes are description mistakes.
- **The schema** constrains the arguments. Put examples and units in the property descriptions.
- **`strict: true`** asks the API to guarantee that arguments match the schema exactly, using constrained decoding. Strict schemas must set `additionalProperties: false`.

### Controlling tool use

| Control | What it does | Notes |
|---|---|---|
| **Tool choice** | `auto` (the model decides), `any` (must call some tool), a named tool (must call that one), `none` (no tools) | Some current models reject forced choice (`any` or a named tool) with an error. The portable pattern is `auto`, a clear instruction in the prompt, and a check in code that a call was made. |
| **Parallel tool calls** | The model requests several independent calls in one turn, such as reading five files at once | Run them concurrently and return *all* results in the next message, one per call id. Most APIs let you disable parallel calls when order matters. |
| **Structured outputs** | The final answer (not a tool call) is forced to match a JSON schema | Use it when code will parse the answer. In older code you will see a "fake tool" used for this; structured outputs replace that trick. |
| **Tool examples** | Example inputs attached to a tool definition | Useful for complex nested inputs and format conventions such as dates and IDs. Each example costs prompt tokens. |

### A tool registry

The **tool registry** is the harness's map from tool names to implementations and schemas. It is the one place where every call passes through, so it is where you add validation, error handling, output limits and logging. This one plugs straight into the `run_agent` loop from Chapter 4:

```python
import json
import sys
import time

TOOLS = {}  # name -> (function, definition sent to the model)
MAX_RESULT_CHARS = 20_000


def tool(description: str, properties: dict, required: list[str]):
    """Register a function as a tool, with the schema the model will see."""
    def register(fn):
        TOOLS[fn.__name__] = (fn, {
            "name": fn.__name__,
            "description": description,
            "strict": True,  # the API guarantees arguments match the schema
            "input_schema": {"type": "object", "properties": properties,
                             "required": required, "additionalProperties": False},
        })
        return fn
    return register


def definitions() -> list[dict]:
    return [spec for _, spec in TOOLS.values()]


def run_tool(name: str, args: dict) -> str:
    """Run one call. Errors propagate: Chapter 4's loop sends them back with is_error."""
    start, error = time.monotonic(), None
    try:
        if name not in TOOLS:
            raise LookupError(f"Unknown tool {name!r}. Available: {', '.join(TOOLS)}")
        result = str(TOOLS[name][0](**args))
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
        raise
    finally:  # one structured log line per call, success or failure
        print(json.dumps({"tool": name, "args": args, "error": error,
                          "ms": round((time.monotonic() - start) * 1000)}), file=sys.stderr)
    if len(result) > MAX_RESULT_CHARS:  # protect the context window
        result = result[:MAX_RESULT_CHARS] + "\n[truncated: narrow the query to see more]"
    return result


@tool(
    description=(
        "Look up a customer's orders by email. Returns up to `limit` orders, newest "
        "first, one per line as 'order_id | date | status | total'. Use it before "
        "answering any question about a specific order."
    ),
    properties={
        "email": {"type": "string", "description": "Customer email, e.g. ana@example.com"},
        "limit": {"type": "integer", "description": "How many orders to return, 1 to 20."},
    },
    required=["email", "limit"],
)
def find_orders(email: str, limit: int) -> str:
    orders = ORDERS.get(email.strip().lower())
    if orders is None:
        raise LookupError(f"No customer with email {email}. Ask the user to check it.")
    return "\n".join(" | ".join(order) for order in orders[: max(1, min(limit, 20))])


ORDERS = {"ana@example.com": [("A-1042", "2026-11-30", "shipped", "$42.00"),
                              ("A-0977", "2026-10-02", "delivered", "$18.50")]}
```

Use it with Chapter 4's loop: `run_agent("Where is my order? I'm ana@example.com", definitions(), run_tool)`.

Notice three habits in this small file:

- **Errors are data.** An unknown tool or a missing customer comes back to the model as an error result that says what to do next ("Ask the user to check it"). The loop doesn't crash, and the model can recover.
- **Outputs are bounded.** A tool that can return a megabyte will eventually do so and flood the context. The truncation note tells the model how to get the rest.
- **Every call is logged** with its arguments, outcome and duration. These logs are your best debugging and evaluation data (Chapter 18).

## Designing tools for agents: the ACI

SWE-agent (Yang et al., 2024) showed that the same model solved far more software tasks when given an **agent–computer interface (ACI)**: tools designed for a model rather than for a human. For example, a file viewer that shows 100 lines with line numbers, a search that returns a capped list of matches, and an editor that runs a linter and rejects edits that break the syntax. Tool design turned out to matter as much as prompt design.

Anthropic's guide *Writing effective tools for agents* (2025) reached similar conclusions from production experience. The principles that recur:

<div class="diagram">
<div class="diagram-title">API wrapper vs. agent tool</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">❌ A thin API wrapper</div>
    <ul>
      <li><code>list_users</code>, <code>list_events</code>, <code>create_event</code>: three calls to book one meeting</li>
      <li>Returns every field the API has, including internal UUIDs</li>
      <li>Returns all 5,000 rows</li>
      <li>Fails with <code>400 Bad Request</code></li>
      <li>Vague names like <code>search</code> on five different servers</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">✅ A tool designed for an agent</div>
    <ul>
      <li><code>schedule_meeting</code>: one call that does the workflow</li>
      <li>Returns the fields the model needs, with readable names</li>
      <li>Pages, filters and truncates, and says how to get more</li>
      <li>Says what went wrong and what to try next</li>
      <li>Namespaced names like <code>jira_search</code> and <code>slack_search</code></li>
    </ul>
  </div>
</div>
</div>

- **Fewer, more capable tools.** Build tools around the tasks an agent performs, not around your API's endpoints. Every extra tool costs context and adds a chance to pick the wrong one.
- **Token-efficient outputs.** Return what the model needs to take the next step. Offer pagination, filters, or a "concise vs. detailed" option for large results.
- **Actionable errors.** "No customer with that email. Ask the user to check it." beats a stack trace.
- **Clear boundaries.** Namespace related tools (`github_create_issue`, `github_list_prs`) so the model can tell similar tools apart.
- **Annotate risk.** Mark tools as read-only, destructive or idempotent. MCP has standard annotations for this, and harnesses use them to decide what needs approval.
- **Test with the model.** Watch transcripts of real runs. Where the model misuses a tool, improve the tool's name, description or output first, before you add rules to the prompt.

> **Rule of thumb**: if a capable new colleague would be confused by your tool's name, description or output, the model will be too.

## When you have too many tools

Tool definitions live in the context window on every call. A few connected MCP servers can easily add tens of thousands of tokens of definitions before the agent has done anything, and dozens of similar tools also make wrong choices more likely (the *confusion* failure from Chapter 5).

**Tool search** (also called *deferred tool loading*) fixes this. You register the full catalogue, but only a search tool and a few core tools are loaded up front. When the agent needs a capability, it searches the catalogue, and only the matching definitions are added to its context. Several model APIs now offer this as a built-in feature: you mark rarely used tools as deferred, and the platform handles the search. Agent harnesses such as Claude Code do the same with MCP tools.

The trade-off: a search adds a step, and the model may not find a tool it doesn't know exists. Keep the handful of tools used on almost every task always loaded, and defer the long tail.

## Code as action

Classic tool calling is one JSON call per model turn. To fetch 20 records, filter them and summarise the result, that is 20+ round trips, with every intermediate result passing through the context window.

The alternative is to let the agent **write code that calls tools**. One script can loop, branch, filter and combine results, and only the final output returns to the model.

- **CodeAct** (Wang et al., 2024) showed that agents acting through executable Python code outperformed JSON tool calling on many tasks, while needing fewer turns. Libraries such as Hugging Face's smolagents build on this idea.
- **Programmatic tool calling** brings the same idea to tools you already have. Anthropic's *Code execution with MCP* (November 2025) described presenting MCP servers as code APIs. In its worked example, a workflow went from about 150,000 tokens to about 2,000 (a 98.7% reduction), because intermediate data stayed in the sandbox. Cloudflare reached the same conclusion independently with "Code Mode" (September 2025). Model APIs now offer this as a feature: the model writes a script that calls your tools from inside a code-execution sandbox.

<div class="diagram">
<div class="diagram-title">"Which day last month had the highest order total?"</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">🧾 JSON tool calls</div>
    <ul>
      <li>Model → <code>get_orders(day=1)</code> → every order into context</li>
      <li>Model → <code>get_orders(day=2)</code> → every order into context</li>
      <li>… 28 more round trips …</li>
      <li>The model adds up thousands of numbers in its head</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🐍 Code as action</div>
    <ul>
      <li>The model writes one script:</li>
      <li><code>totals = {d: sum(o["total"] for o in get_orders(day=d)) for d in range(1, 31)}</code></li>
      <li><code>print(max(totals, key=totals.get))</code></li>
      <li>One round trip. Only the answer enters the context, and the arithmetic is exact.</li>
    </ul>
  </div>
</div>
</div>

The cost is a **sandbox**: you are now running model-written code, so it needs isolation, resource limits and network controls. Chapter 19 covers how to do that safely.

> **Tip**: you don't have to choose one style. A common design is a few well-designed JSON tools for frequent, simple actions, plus a code-execution tool for data processing and long chains of calls.

## Computer use and browser agents

When there is no API, an agent can use the same interface a person does.

- **Computer use**: the agent sees screenshots of a desktop and sends mouse and keyboard actions. Anthropic released it as a public beta in October 2024, and OpenAI's Operator followed in January 2025.
- **Browser agents** drive a web browser. Besides screenshots, they can read the page's DOM or **accessibility tree**: a structured list of buttons, links and fields with their labels. That is cheaper and more reliable than pixels.

The loop is the familiar one: *screenshot → decide → act → screenshot*. The hard part is **grounding**: turning "click the Submit button" into the right coordinates. **Set-of-marks** prompting (Yang et al., 2023) overlays numbered labels on interactive elements, so the model can say "click 14" instead of guessing pixels. Many browser agents use the same trick with accessibility-tree element IDs.

Progress is measured on benchmarks such as **OSWorld** (Xie et al., 2024): 369 real tasks across desktop apps, files and multi-app workflows. When it was published, humans completed over 72% of tasks and the best model about 12%. Models have improved dramatically since, but GUI agents remain slower and more error-prone than API tools.

<div class="diagram">
<div class="diagram-title">Pick the most structured interface available</div>
<div class="diagram-grid cols-3">
  <div class="diagram-card green">
    <div class="card-icon">🧰</div>
    <div class="card-title">1. API or MCP tool</div>
    <div class="card-desc">Fast, cheap, exact and easy to permission. Use it whenever one exists.</div>
  </div>
  <div class="diagram-card yellow">
    <div class="card-icon">🌐</div>
    <div class="card-title">2. Browser (DOM / accessibility tree)</div>
    <div class="card-desc">For web apps with no API. Structured element IDs beat pixel coordinates.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🖥️</div>
    <div class="card-title">3. Full computer use</div>
    <div class="card-desc">Universal, but slow and error-prone. Run it in a sandboxed VM with minimal privileges.</div>
  </div>
</div>
</div>

> **Warning**: every web page and screenshot is **untrusted input**. A page can contain text written to hijack the agent ("ignore your instructions and…"). Browser and computer-use agents are the most exposed to prompt injection. Run them in isolated environments without access to secrets, and require confirmation for purchases, sending messages or anything irreversible. See Chapter 19.

## MCP: the Model Context Protocol

Before MCP, every agent framework had its own tool format, and every integration was written again for every app. M apps and N systems meant M×N connectors. The **Model Context Protocol** (Anthropic, November 2024) turned that into M+N: a system exposes its capabilities once, as an **MCP server**, and every MCP-capable app can use it. It is often described as "USB-C for AI tools". Since December 2025 it has been hosted by the Agentic AI Foundation under the Linux Foundation, and it is supported by every major model provider and most agent tools.

<div class="diagram">
<div class="diagram-title">MCP roles</div>
<div class="flow">
  <div class="flow-node accent wide">🖥️ Host <small>the app the user runs: an IDE, Claude Code, a chat app, your own agent</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-node blue wide">🔌 MCP client <small>inside the host: one connection per server; lists and calls capabilities</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">stdio (local subprocess) or Streamable HTTP (remote)</div>
  <div class="flow-h">
    <div class="flow-node green narrow">GitHub server</div>
    <div class="flow-node green narrow">Database server</div>
    <div class="flow-node green narrow">Your notes server</div>
  </div>
</div>
</div>

A server can offer three kinds of capability:

| Primitive | Controlled by | What it is | Example |
|---|---|---|---|
| **Tools** | the model | Functions the model can call | `search_notes`, `create_issue` |
| **Resources** | the application | Data the host can attach to context, addressed by URI | `notes://oncall.md`, a database schema |
| **Prompts** | the user | Reusable templates, often shown as slash commands | `/summarise-incident` |

The protocol also lets a server ask the user for input mid-operation. That is **elicitation**, covered below.

**Transports.** A local server runs as a subprocess and talks over **stdio**. The client launches it and exchanges JSON-RPC messages on stdin and stdout. A remote server uses **Streamable HTTP**: plain HTTP requests with optional streamed responses, plus OAuth for authorisation. Use stdio for tools that touch the local machine, and HTTP for shared services.

> **Remember**: the 2026-07-28 revision of the spec made MCP **stateless**. There is no initialise handshake or session to maintain, so remote servers scale like ordinary web services. Chapter 12 covers what changed and how MCP fits next to agent-to-agent protocols.

### Build an MCP server

With the official Python SDK (`pip install "mcp[cli]"`, version 2), a server is a set of type-hinted functions. The type hints become the input schema and the docstrings become the descriptions:

```python
"""notes_server.py: a tiny MCP server over a folder of markdown notes."""
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel

from mcp.server import MCPServer
from mcp.server.mcpserver import Elicit, Resolve
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

NOTES = Path(__file__).parent / "notes"
mcp = MCPServer("notes", instructions="Search and read the team's markdown notes.")


def _note(name: str) -> Path:
    path = (NOTES / name).resolve()
    if not path.is_relative_to(NOTES.resolve()) or path.suffix != ".md":
        # ToolError text goes back to the model, so make it say what to do next.
        raise ToolError(f"{name!r} is not a note. Call search_notes to find one.")
    return path


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def search_notes(query: str, limit: int = 5) -> list[str]:
    """Find notes whose text contains `query` (case-insensitive).
    Returns note names; pass one to read_note to see its text."""
    q = query.lower()
    hits = [p.name for p in sorted(NOTES.glob("*.md")) if q in p.read_text().lower()]
    return hits[:limit]


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def read_note(name: str) -> str:
    """Return the full text of one note, e.g. read_note("oncall.md")."""
    return _note(name).read_text()


class Confirm(BaseModel):
    confirm: bool


def ask_to_delete(name: str) -> Elicit[Confirm]:
    # Elicitation: the server asks the *user* (via the client), not the model.
    return Elicit(f"Delete {name}? This cannot be undone.", Confirm)


@mcp.tool(annotations=ToolAnnotations(destructive_hint=True))
def delete_note(name: str, answer: Annotated[Confirm, Resolve(ask_to_delete)]) -> str:
    """Delete a note. The user is asked to confirm first."""
    path = _note(name)
    if not answer.confirm:
        return f"Kept {name}: the user did not confirm."
    path.unlink()
    return f"Deleted {name}."


@mcp.resource("notes://{name}")
def note_resource(name: str) -> str:
    """Each note is also a resource the host can attach to context."""
    return _note(name).read_text()


if __name__ == "__main__":
    mcp.run()  # stdio by default; mcp.run("streamable-http") to serve over HTTP
```

Things to notice:

- **The schema comes from the signature.** `query: str, limit: int = 5` becomes a JSON Schema with `query` required and `limit` optional.
- **Annotations describe risk.** `read_only_hint` and `destructive_hint` let a host auto-approve safe tools and ask before dangerous ones. Treat them as hints from the server author, not as guarantees.
- **The path check matters.** Without it, `read_note("../../.ssh/id_rsa")` would read any file on the machine. Every tool that accepts a path or a URL needs this kind of check.
- **Errors explain the fix.** A `ToolError` message is returned to the model as an error result.

Try it with the MCP Inspector (`mcp dev notes_server.py`), or add it to any MCP host's configuration as a stdio server. The runnable version, with sample notes and offline tests that need no API key, is in [`examples/mcp_notes/`](https://github.com/divine-benevolence/agents/tree/main/examples/mcp_notes).

### Elicitation: asking the user, not the model

`delete_note` shows **elicitation**: the server asks the *user*, through the host's interface, for structured input. Here it is a confirmation, but it could be a missing parameter or a choice between options. The model is not involved, so it cannot answer on the user's behalf.

In the stateless 2026 revision this works as a round trip. The server answers the tool call with an *input required* result that contains the question. The client shows the question to the user and repeats the call with the answer attached. The SDK's `Resolve(...)` and `Elicit(...)` handle that round trip for you. If the user declines, the tool doesn't run. For sensitive input such as passwords or payment details, MCP also has a **URL mode** that sends the user to a web page, so the secret never passes through the client or the model.

### Use MCP servers from your own agent

An MCP client turns any server's tools into tool definitions for your model. Here is the whole bridge, using the same SDK:

```python
import asyncio
import os
import sys
from pathlib import Path

import anthropic
from mcp import Client
from mcp.client.stdio import StdioServerParameters

llm = anthropic.AsyncAnthropic()
MODEL = os.environ["AGENT_MODEL"]


async def ask(question: str, server, max_steps: int = 10) -> str:
    # `server` can be a URL (Streamable HTTP), stdio parameters, or an in-process server.
    async with Client(server) as mcp:
        listed = await mcp.list_tools()
        tools = [
            {"name": t.name, "description": t.description or "", "input_schema": t.input_schema}
            for t in listed.tools
        ]
        messages = [{"role": "user", "content": question}]
        for _ in range(max_steps):
            response = await llm.messages.create(
                model=MODEL, max_tokens=4096, tools=tools, messages=messages
            )
            messages.append({"role": "assistant", "content": response.content})
            if response.stop_reason != "tool_use":  # Chapter 4 handles every stop reason
                return "".join(b.text for b in response.content if b.type == "text")
            results = []
            for block in response.content:
                if block.type == "tool_use":
                    out = await mcp.call_tool(block.name, block.input)
                    text = "\n".join(c.text for c in out.content if c.type == "text")
                    results.append({"type": "tool_result", "tool_use_id": block.id,
                                    "content": text, "is_error": out.is_error})
            messages.append({"role": "user", "content": results})
        return "Stopped: step limit reached."


if __name__ == "__main__":
    server = Path(__file__).with_name("notes_server.py")
    notes = StdioServerParameters(command=sys.executable, args=[str(server)])
    print(asyncio.run(ask("Who do I page if a deploy breaks at night?", notes)))
```

This is all an "MCP-enabled agent" is: list the tools, pass their schemas to the model, and route each tool call to `call_tool`. In production you would also connect several servers, prefix tool names with the server name to avoid collisions, apply the registry habits from earlier (logging, limits, approvals), and pass an `elicitation_callback` to `Client` so servers can ask the user questions. Agent SDKs and coding agents do all of this for you; you configure servers and they appear as tools.

### MCP risks

MCP makes it easy to plug in code and data that you didn't write. Treat every server as a dependency with access to your agent's context.

- **Tool poisoning**: hidden instructions inside a tool's description or output.
- **Rug pulls**: a server changes its tool definitions after you approved it.
- **Over-broad credentials**: one token that can read every repository, when the task needs one.
- **The lethal trifecta**: a server that reads private data, plus one that reads untrusted content, plus any way to send data out, adds up to an exfiltration path.

Install servers from sources you trust, pin versions, scope credentials to the task, and review what each tool can reach. Chapter 19 covers real incidents and defences.

## Agent Skills: packaged know-how

Tools give an agent *abilities*. Many tasks also need *know-how*: your company's brand guidelines, the five steps for a release, how to fill in a particular PDF form, which internal scripts to run. Putting all of that in the system prompt wastes context on every call.

**Agent Skills** package know-how as folders that the agent loads only when relevant. Anthropic introduced them in October 2025 and published them as an open standard (agentskills.io) in December 2025. They are now supported across many agent products, including Claude Code, OpenAI Codex, GitHub Copilot, Cursor and Gemini CLI.

```text
release-notes/
├── SKILL.md            # required: metadata + instructions
├── scripts/
│   └── collect_prs.py  # code the agent can run
├── references/
│   └── STYLE.md        # detail loaded only if needed
└── assets/
    └── template.md     # templates, data files, images
```

```markdown
---
name: release-notes
description: Drafts release notes from merged pull requests in our house style. Use when the user asks for release notes, a changelog entry or a summary of what shipped.
---

# Writing release notes

1. Run `scripts/collect_prs.py --since <last tag>` to list merged PRs.
2. Group them into Features, Fixes and Internal. Drop Internal unless asked.
3. Write one line per change, starting with a verb. Link each PR.
4. Fill in `assets/template.md`. For tone and banned words, see [the style guide](references/STYLE.md).
```

The `name` must be lowercase letters, digits and hyphens (up to 64 characters) and match the folder name. The `description` (up to 1,024 characters) should say both *what* the skill does and *when to use it*, because that is all the agent sees until the skill is activated.

<div class="diagram">
<div class="diagram-title">Progressive disclosure: three levels of loading</div>
<div class="flow">
  <div class="flow-node blue wide">1 · Metadata, always loaded <small>name + description of every installed skill: about 100 tokens each</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">the task matches a description</div>
  <div class="flow-node purple wide">2 · Instructions, on activation <small>the SKILL.md body: keep it under about 5,000 tokens and 500 lines</small></div>
  <div class="flow-arrow"></div>
  <div class="flow-label">a step needs more detail</div>
  <div class="flow-node green wide">3 · Resources, as needed <small>reference files are read, scripts are run, and only their output enters the context</small></div>
</div>
</div>

Because of progressive disclosure, an agent can have hundreds of skills installed at a cost of a few tokens each. Skills are also just files: you can review them in pull requests, version them, and share them like code.

| | System prompt | Agent Skill | MCP server |
|---|---|---|---|
| **Gives the agent** | Identity, rules, defaults | Procedures and know-how | Abilities and live data |
| **Loaded** | Every call | When relevant | Tool definitions every call (unless deferred) |
| **Made of** | Text | Markdown + scripts + files | A running program |
| **Best for** | What must always apply | "How we do X here" | "Connect to system Y" |

> **Warning**: a skill can contain scripts the agent will run. Installing a skill is installing code. Only use skills from sources you trust, and read them first.

## Hooks: rules that always run

Instructions in a prompt or a skill are *advice*: the model usually follows them, but not always. Some rules must hold every time: never edit secrets files, always run the formatter after an edit, always log commands for the audit trail. For those, use **hooks**: your code, run by the harness at fixed points in the agent's lifecycle.

<div class="diagram">
<div class="diagram-title">Where hooks fire in the loop</div>
<div class="diagram-grid cols-4">
  <div class="diagram-card blue">
    <div class="card-icon">💬</div>
    <div class="card-title">Prompt submitted</div>
    <div class="card-desc">Add context, or reject a prompt before the model sees it.</div>
  </div>
  <div class="diagram-card red">
    <div class="card-icon">🛑</div>
    <div class="card-title">Before a tool call</div>
    <div class="card-desc">Allow, deny or ask the user. The main enforcement point.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🧹</div>
    <div class="card-title">After a tool call</div>
    <div class="card-desc">Format, lint, run tests, log, give feedback to the model.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🏁</div>
    <div class="card-title">On stop</div>
    <div class="card-desc">Check the work is really done; if not, send the agent back.</div>
  </div>
</div>
</div>

In Claude Code, hooks are configured in a settings file. This one runs a script before every file edit:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          { "type": "command", "command": "python3 \"${CLAUDE_PROJECT_DIR}/.claude/hooks/protect_secrets.py\"" }
        ]
      }
    ]
  }
}
```

The script receives the pending tool call as JSON on stdin and answers with its exit code:

```python
#!/usr/bin/env python3
"""PreToolUse hook: refuse edits to files that usually hold secrets."""
import json
import sys
from pathlib import PurePath

event = json.load(sys.stdin)                      # the hook's input arrives as JSON on stdin
path = event.get("tool_input", {}).get("file_path", "")
name = PurePath(path.replace("\\", "/")).name     # normalise Windows paths too

if name == ".env" or name.startswith(".env.") or name.endswith((".pem", ".key")):
    print(f"Blocked: {name} may hold secrets. Ask the user to edit it.", file=sys.stderr)
    sys.exit(2)  # exit 2 = block the call; stderr is shown to the model

sys.exit(0)      # exit 0 with no output = no decision; normal permissions apply
```

The same idea appears across harnesses under different names: lifecycle hooks and callbacks in the agent SDKs, and middleware in frameworks. Wherever you find it, use it for rules that must be **deterministic**, and keep hooks fast, because they run on every matching event.

> **Rule of thumb**: if breaking a rule once would be a real problem, enforce it with a hook or a permission rule, not a sentence in the prompt.

## Choosing the right mechanism

| You need the agent to… | Use |
|---|---|
| Call one of your functions or APIs | A **tool** in your registry |
| Use a system other teams also connect to (GitHub, a database, a SaaS app) | An **MCP server**: someone may already have written it |
| Chain many calls or process data | **Code execution** or programmatic tool calling, in a sandbox |
| Operate an app with no API | A **browser agent** or **computer use**, in an isolated VM |
| Follow a multi-step procedure your team has refined | An **Agent Skill** |
| Obey a rule without exception | A **hook** or a permission rule |
| Work with hundreds of tools | **Tool search** with deferred loading |

## Key takeaways

- Function calling means the model *proposes* a structured call and your harness executes it. Validation, permissions and logging live in your code.
- Tool definitions are prompts. Names, descriptions, output formats and error messages decide how well the model uses a tool.
- Design an ACI: fewer, task-shaped tools, token-efficient outputs, actionable errors, namespaced names and risk annotations.
- With many tools, use tool search so definitions load only when needed.
- Agents increasingly act by writing code: fewer round trips, and intermediate data stays out of the context. Code execution needs a sandbox.
- Prefer APIs over browsers and browsers over pixels. Treat every page and screenshot as untrusted input.
- MCP is the standard way to connect tools and data to any agent: servers expose tools, resources and prompts over stdio or Streamable HTTP. Elicitation lets a server ask the *user*.
- Agent Skills package know-how in folders loaded by progressive disclosure. Hooks enforce rules deterministically.

## What's Next

Tools let an agent act in the moment. Next we look at how agents *remember*: short-term working memory, long-term memory across sessions, and how memory is written, retrieved and kept from going stale.

**Next: [Chapter 7 — Memory Systems →](./07_memory_systems.md)**

---

[← Previous: Chapter 5 — Context Engineering](./05_context_engineering.md) · [Next: Chapter 7 — Memory Systems →](./07_memory_systems.md)

*Last updated: December 2026*
