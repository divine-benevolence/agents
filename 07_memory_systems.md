[← Back to Table of Contents](./README.md)

# Chapter 7 — Memory Systems

A model remembers nothing between calls. Everything an agent "knows" on a given step is either in the model's weights or in the context window you assembled for that step. **Memory** is the machinery that decides what from the past gets back into that window: earlier steps of this task, last week's conversation, the lesson learned from a failed deploy, the user's preferred language.

Seen this way, memory is [context engineering](./05_context_engineering.md) across time. Chapter 5 covered keeping *one* session's context lean. This chapter covers what to keep *between* steps, sessions and tasks, how to store it, how to find it again, and how to stop it going stale or being poisoned.

## Kinds of memory

The CoALA framework (Sumers et al., 2023) borrowed terms from cognitive science that are now standard for describing agent memory:

<div class="diagram">
<div class="diagram-title">Agent memory, by kind</div>
<div class="layer-stack">
  <div class="layer accent">⚡ Working memory <small>What is in the context window on this call. Exact and immediate, but small, and gone when the call ends.</small></div>
  <div class="layer blue">📖 Episodic memory <small>Specific past experiences: "the deploy on 3 March failed because the migration hadn't run".</small></div>
  <div class="layer green">🧠 Semantic memory <small>General facts: "the user prefers TypeScript", "the API allows 100 requests a minute".</small></div>
  <div class="layer purple">🛠️ Procedural memory <small>How to do things: system prompts, instruction files, Agent Skills, and the model's own weights.</small></div>
</div>
</div>

A second, more practical distinction is *lifetime*:

- **Short-term memory** lasts one session or task: the message history, the plan, the to-do list, scratch notes. The harness keeps it and feeds it back on every call.
- **Long-term memory** survives across sessions: user preferences, project facts, lessons learned. It lives outside the model in files or databases, and the agent retrieves it when relevant.

| Kind | Agent implementation | Example |
|---|---|---|
| Working | The context window | The last three tool results |
| Episodic | Logs, transcripts, past-run summaries | "Last time, the test suite needed `--runInBand`" |
| Semantic | Fact files, vector stores, knowledge graphs | "Customer X is on the Enterprise plan" |
| Procedural | System prompt, `CLAUDE.md` / `AGENTS.md`, Skills | "Always run the linter before committing" |

## Short-term memory: state within a task

Within one task, the message history *is* the memory, and Chapter 5's techniques (clearing old tool results, compaction, sub-agents) keep it from overflowing. Two more patterns matter once tasks get long.

**Persist the state.** Save the conversation and the agent's state after every step. Frameworks call this a *checkpointer* (LangGraph) or a *session* (the OpenAI Agents SDK, Google ADK). Saving state lets a crashed or paused agent resume, lets a human inspect or edit the state before it continues, and lets you replay a run when debugging.

**Take structured notes.** Long-running agents do better when they write their progress to a file outside the context window: a to-do list, a `NOTES.md`, a progress log, a test-status file. After compaction, or in a fresh context window, the agent reads its notes and carries on. Coding agents do this with to-do tools and progress files, and it is the main technique behind agents that work for hours (Chapter 17).

> **Key idea**: a note on disk costs nothing until it is read. History in the context window costs tokens and attention on every call. When information must survive, write it down rather than leaving it in the history.

## Long-term memory: the four operations

Every long-term memory system, however it is built, has to answer four questions:

<div class="diagram">
<div class="diagram-title">The memory lifecycle</div>
<div class="cycle">
  <div class="cycle-step blue">✍️ <strong>Write</strong><br><small>What is worth remembering, and who decides?</small></div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">🗄️ <strong>Store</strong><br><small>Files, a vector store, a knowledge graph, a database</small></div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">🔍 <strong>Retrieve</strong><br><small>Which memories go into the context, and when?</small></div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step orange">🧹 <strong>Maintain</strong><br><small>Merge, correct, expire and forget</small></div>
</div>
</div>

### Who writes memory?

<div class="diagram">
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">🔥 In the hot path</div>
    <ul>
      <li>The agent decides, mid-task, to save something, using a memory tool</li>
      <li>Memories are available immediately</li>
      <li>Costs tokens and latency during the task</li>
      <li>Quality depends on the agent's judgement</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🌙 In the background</div>
    <ul>
      <li>A separate process reads finished transcripts and extracts memories</li>
      <li>No cost to the live task; can use a cheaper model</li>
      <li>Memories arrive late</li>
      <li>Can also consolidate, deduplicate and correct</li>
    </ul>
  </div>
</div>
</div>

Production systems often do both: the agent saves what it knows to be important, and a background job tidies up afterwards.

### A memory tool

The simplest long-term memory that works well is a **directory of text files that the agent manages itself**. Models are good at reading and editing files, people can inspect and correct them, and they work with version control. Anthropic's API offers this as a built-in **memory tool**: the model issues file commands (`view`, `create`, `str_replace`, `insert`, `delete`, `rename`) on a `/memories` directory, and your code decides where the files are actually stored. Anthropic reported that, on its internal agentic-search evaluation, the memory tool combined with context editing improved performance by 39% over the baseline.

Here is a provider-neutral version that plugs into Chapter 4's loop:

```python
from pathlib import Path

ROOT = Path("memories")  # in a multi-user system: one directory per user

MEMORY_TOOL = {
    "name": "memory",
    "description": (
        "Your long-term memory: a directory of text files that persists between sessions. "
        "At the start of a task, view /memories and read what is relevant. Save durable "
        "facts, decisions and lessons as you learn them. Keep files short and organised by "
        "topic, and fix or delete anything that turns out to be wrong. Never store secrets."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "command": {"type": "string", "enum": ["view", "create", "str_replace", "delete"]},
            "path": {"type": "string", "description": "Under /memories, e.g. /memories/user.md"},
            "file_text": {"type": "string", "description": "create: the whole file"},
            "old_str": {"type": "string", "description": "str_replace: exact text to replace"},
            "new_str": {"type": "string", "description": "str_replace: the replacement"},
        },
        "required": ["command", "path"],
    },
}


def _resolve(path: str) -> Path:
    if path != "/memories" and not path.startswith("/memories/"):
        raise ValueError(f"{path} is not under /memories")
    target = (ROOT / path.removeprefix("/memories").lstrip("/")).resolve()
    if not target.is_relative_to(ROOT.resolve()):  # blocks ../ and symlink escapes
        raise ValueError(f"{path} is outside /memories")
    return target


def memory(command: str, path: str, file_text: str = "",
           old_str: str = "", new_str: str = "") -> str:
    ROOT.mkdir(parents=True, exist_ok=True)
    target = _resolve(path)
    if command != "create" and not target.exists():
        raise FileNotFoundError(f"{path} does not exist. View /memories to list saved files.")
    if command == "view" and target.is_dir():
        root = ROOT.resolve()
        files = [p.relative_to(root).as_posix() for p in sorted(target.rglob("*")) if p.is_file()]
        return "\n".join(f"/memories/{f}" for f in files) or "(no memories yet)"
    if command == "view":
        lines = target.read_text().splitlines()
        return "\n".join(f"{n:4} {line}" for n, line in enumerate(lines, 1))
    if command == "create":
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(file_text)
        return f"Saved {path}"
    if command == "str_replace":
        text = target.read_text()
        if text.count(old_str) != 1:
            raise ValueError(f"old_str must occur exactly once in {path}")
        target.write_text(text.replace(old_str, new_str))
        return f"Updated {path}"
    if command == "delete":
        target.unlink()
        return f"Deleted {path}"
    raise ValueError(f"Unknown command {command!r}")
```

Add `MEMORY_TOOL` to the agent's tools and route calls to `memory(**args)`. Then put one line in the system prompt: *"Check your memory before starting, and save what you learn."*

The `_resolve` check is not optional. The model chooses the paths, and anything the model chooses can be influenced by injected text, so `/memories/../../home/user/.ssh/id_rsa` must fail. The SDK helpers for memory tools perform the same check.

> **Warning**: memory turns a one-off prompt injection into a permanent one. If an agent reads a malicious web page and then *saves* what it read, every future session is affected. This is **memory poisoning** (OWASP ASI06). Record where each memory came from, and don't let a session that has read untrusted content write long-term memory without review. See Chapter 19.

## Retrieval: finding the right memory

A file-based memory works while it fits in a quick `view`. With thousands of memories or documents, the agent needs search.

**Embeddings and vector stores.** An **embedding** model turns text into a vector in which similar meanings sit close together. A **vector store** indexes these vectors so you can find the nearest neighbours of a query quickly. That gives you search by meaning: a query for "refund policy" finds a chunk titled "Returns and reimbursements".

**Chunking.** Documents are split into retrievable **chunks** before embedding. Too small, and a chunk loses its context ("it increased by 3%": what did?). Too large, and the embedding blurs several topics together. Splitting on document structure (headings, functions, paragraphs) usually beats fixed character counts.

**Hybrid search.** Vectors are weak at exact matches: error codes, function names, IDs, rare terms. Keyword search (BM25) is strong at exactly those. Run both and merge the results. **Reciprocal rank fusion** is the standard way to merge, because it needs only ranks, not comparable scores:

```python
def rrf(*rankings: list[str], k: int = 60) -> list[str]:
    """Reciprocal rank fusion: merge result lists, e.g. keyword search and vector search."""
    scores: dict[str, float] = {}
    for ranking in rankings:
        for rank, doc_id in enumerate(ranking, start=1):
            scores[doc_id] = scores.get(doc_id, 0.0) + 1 / (k + rank)
    return sorted(scores, key=scores.get, reverse=True)
```

**Reranking.** Retrieve generously (say 50–100 candidates), then score each against the query with a slower, more precise **reranker** model and keep the top few. It is cheap compared with the cost of putting wrong chunks in front of the model.

**Contextual chunks.** Before embedding a chunk, prepend a sentence or two explaining where it sits in the document ("From Acme's Q2 2025 report, revenue section: …"). In Anthropic's *Contextual Retrieval* experiments (2024), contextual embeddings plus contextual BM25 cut top-20 retrieval failures by 49%, and adding reranking cut them by 67%.

### Similarity isn't everything

For an agent's *own* memories, the most similar memory is not always the most useful. The Generative Agents paper (Park et al., 2023) scored each memory on three things and added them up:

- **Recency**: memories used recently score higher, decaying exponentially over time.
- **Importance**: when a memory is written, the model rates it from 1 (mundane) to 10 (crucial).
- **Relevance**: similarity between the memory and the current situation.

```python
import math
import time
from dataclasses import dataclass, field


@dataclass
class Memory:
    text: str
    importance: float               # 1-10, rated by the model when the memory is written
    embedding: list[float]
    last_used: float = field(default_factory=time.time)


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


def _scale(xs: list[float]) -> list[float]:
    lo, hi = min(xs), max(xs)
    return [(x - lo) / (hi - lo) if hi > lo else 1.0 for x in xs]


def recall(memories: list[Memory], query: list[float], k: int = 5,
           now: float | None = None) -> list[Memory]:
    """Rank by recency + importance + relevance, as in Generative Agents (Park et al., 2023)."""
    if not memories:
        return []
    now = time.time() if now is None else now
    recency = _scale([0.995 ** ((now - m.last_used) / 3600) for m in memories])  # decays per hour
    importance = _scale([m.importance for m in memories])
    relevance = _scale([cosine(m.embedding, query) for m in memories])
    scores = [r + i + v for r, i, v in zip(recency, importance, relevance)]
    best = sorted(range(len(memories)), key=scores.__getitem__, reverse=True)[:k]
    for idx in best:
        memories[idx].last_used = now  # using a memory keeps it fresh
    return [memories[idx] for idx in best]
```

Here a 60-day-old memory about a production outage (importance 9) can outrank a recent but trivial one. Retrieving a memory also refreshes its recency, so memories that keep proving useful stay near the top.

## From RAG to agentic RAG

**Retrieval-augmented generation (RAG)** inserts retrieved documents into the prompt before generation. Classic RAG is a fixed pipeline: one query, one retrieval, one answer. Agents turn retrieval into a tool.

<div class="diagram">
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">📄 Classic RAG</div>
    <ul>
      <li>Retrieve once, using the user's question as the query</li>
      <li>Whatever comes back goes into the prompt</li>
      <li>Bad retrieval means a bad answer</li>
      <li>Fast, cheap and predictable</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">🔁 Agentic RAG</div>
    <ul>
      <li>The agent decides whether, when and what to search</li>
      <li>It rewrites queries, follows leads and searches again</li>
      <li>It checks whether the results actually answer the question</li>
      <li>Slower and costlier, but much better on hard questions</li>
    </ul>
  </div>
</div>
</div>

Deep-research agents are agentic RAG at scale: dozens of searches, each informed by the last. Coding agents push it further: many skip vector indexes entirely and search the code with tools like `grep`, `glob` and file reads, which are always up to date and exact. Use a vector index when the corpus is large, mostly prose, and searched by meaning. Use agentic keyword search when the corpus changes often or is searched by exact names.

> **Rule of thumb**: start with retrieval as a tool and let the agent call it. Add a fixed retrieval step only for the cases where you always need the same context, and where saving a turn matters.

## Memory architectures

Beyond files and vector stores, four designs are worth knowing:

<div class="diagram">
<div class="diagram-grid cols-2">
  <div class="diagram-card blue">
    <div class="card-icon">💾</div>
    <div class="card-title">Virtual context (MemGPT)</div>
    <div class="card-desc">Packer et al. (2023) treat the context window like RAM and external storage like disk. The agent pages information in and out with memory functions, and keeps a small editable "core memory" always in context. The project became Letta.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🕸️</div>
    <div class="card-title">Knowledge-graph memory</div>
    <div class="card-desc">Memories become entities and relationships, with timestamps for when each fact was true. Zep's Graphiti (2025) keeps a <em>temporal</em> graph, so "Ana manages billing" can be superseded without losing the history.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🧪</div>
    <div class="card-title">Extract-and-update</div>
    <div class="card-desc">After each exchange, a model extracts candidate facts and compares them with what is stored, then decides to add, update, delete or ignore each one. This is the pattern popularised by Mem0.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🌙</div>
    <div class="card-title">Sleep-time compute</div>
    <div class="card-desc">Use idle time between interactions to reorganise memory and pre-compute likely answers. Lin et al. (2025) needed about 5× less compute at question time for the same accuracy on their benchmarks.</div>
  </div>
</div>
</div>

**Consolidation** ties these together. Raw memories pile up, duplicate each other and contradict each other. Periodically merge them into higher-level knowledge ("the user has asked for TypeScript three times": *prefers TypeScript*), resolve contradictions in favour of the newer fact, and delete what is stale. Generative Agents called this *reflection*. Without it, memory gets worse the more it is used.

## Procedural memory: agents that learn how

Procedural memory, knowing *how*, is where agents have improved most in practice, and it needs no vector store:

- **Instruction files** such as `CLAUDE.md` and `AGENTS.md` load at the start of every session with project conventions, commands and gotchas. Coding agents can update them: "remember that we use pnpm" becomes a line in the file.
- **Agent Skills** (Chapter 6) package procedures that load when relevant.
- **Reflections** turn experience into rules. In Reflexion (Shinn et al., 2023), an agent that failed a task wrote a short lesson for itself in natural language, and that lesson in its next attempt improved its success rate. In production, the equivalent is a lessons file reviewed by a human.

> **Tip**: when an agent makes the same mistake twice, the fix usually belongs in procedural memory, such as a line in the instruction file or a step in a skill, not in a smarter retrieval system.

## Memory hygiene

Memory that is wrong is worse than no memory, because the agent trusts it. Design for these failure modes from the start:

| Problem | Example | Mitigation |
|---|---|---|
| **Staleness** | "Ana manages billing", a year after she moved teams | Timestamps, validity periods, expiry, re-verifying before acting |
| **Contradiction** | Two memories disagree about the deploy process | Consolidation that prefers newer facts and keeps a history |
| **Poisoning** | Injected text saved as a "fact" | Provenance, review of writes from tainted sessions, read-only memory for untrusted tasks |
| **Privacy** | Personal data kept forever, or shown to the wrong user | Per-user stores, no secrets, deletion on request, data-retention rules (GDPR, CCPA) |
| **Bloat** | 5,000 near-duplicate memories | Deduplication, importance thresholds, forgetting |
| **Over-personalisation** | The agent tells users what their history suggests they want to hear | Keep preferences about *format*, not conclusions; evaluate with and without memory |

## Choosing a memory design

| You need… | Start with |
|---|---|
| Continuity within a long task | Structured notes on disk + compaction (Chapter 5) |
| Resume, replay or human review of a run | A checkpointer or session store |
| User preferences and project facts across sessions | A file-based memory tool, or `CLAUDE.md` / `AGENTS.md` |
| Questions over a large document collection | Hybrid search + reranking, exposed as a tool (agentic RAG) |
| Facts that change over time, with relationships | A temporal knowledge graph |
| Memory across many users at scale | A managed memory layer, with per-user isolation |

Start simple. A well-maintained directory of markdown files beats a neglected vector store, and you can read it.

## Key takeaways

- Memory is context engineering across time: deciding what from the past gets back into the window.
- Working, episodic, semantic and procedural memory are different things, stored and retrieved differently.
- Within a task, persist state and keep structured notes on disk. Across tasks, use long-term memory that the agent writes, retrieves and maintains.
- A file-based memory tool is simple, inspectable and effective. Sandbox its paths.
- For retrieval: chunk on structure, use hybrid search with rank fusion, rerank, and add context to chunks. For an agent's own memories, weigh recency and importance as well as similarity.
- Agentic RAG makes retrieval a tool the agent calls repeatedly. Coding agents often prefer exact, always-fresh search with grep.
- Consolidate and forget, or memory degrades. Treat memory writes as a security boundary: poisoned memory persists.

## What's Next

Memory gives an agent a past. Next we look at how agents reason about the *future*: planning, decomposing problems, reflecting on mistakes, and how reasoning models changed the picture.

**Next: [Chapter 8 — Planning & Reasoning →](./08_planning_and_reasoning.md)**

---

[← Previous: Chapter 6 — Tools, MCP & Skills](./06_tools_mcp_and_skills.md) · [Next: Chapter 8 — Planning & Reasoning →](./08_planning_and_reasoning.md)

*Last updated: December 2026*
