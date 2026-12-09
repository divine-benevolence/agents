[← Back to Table of Contents](./README.md)

# Chapter 5 — Context Engineering

An agent calls its model dozens or hundreds of times. Each call sees only what is in the context window at that moment: the instructions, the tool definitions, the history so far, and the results of every action. The model cannot know anything you left out, and it is distracted by everything you left in. **Context engineering** is the work of deciding what goes into that window on every turn. In long-running agents it matters more than any single prompt.

## From prompt engineering to context engineering

In mid-2025 practitioners started to say *context engineering* instead of *prompt engineering*, and the change of name reflects a change in the job:

- **Prompt engineering** is writing one good instruction for one call.
- **Context engineering** is curating the *whole set of tokens* the model sees on *every* call of a loop: system prompt, tools, examples, retrieved documents, memory, message history and tool results. That set changes every turn.

A chatbot's context is mostly the conversation. An agent's context is mostly its own exhaust: tool calls and tool results piling up turn after turn.

<div class="diagram">
<div class="diagram-title">What the model sees on every call</div>
<div class="layer-stack">
  <div class="layer purple">📜 System prompt <small>Role, rules, how to work. Written once; should rarely change mid-run.</small></div>
  <div class="layer blue">🧰 Tool definitions <small>Names, descriptions and schemas. Often thousands of tokens.</small></div>
  <div class="layer accent">📘 Instruction files &amp; memory <small>CLAUDE.md / AGENTS.md, saved notes, user preferences.</small></div>
  <div class="layer green">📚 Retrieved context <small>Documents, search results and files pulled in for this task.</small></div>
  <div class="layer orange">🔁 History &amp; tool results <small>Every action and observation so far. The part that grows.</small></div>
  <div class="layer pink">💬 Latest message <small>The user's request, or the newest tool result.</small></div>
</div>
</div>

> **Key idea**: every step of the agent loop is a fresh, stateless model call over this whole stack. Whatever is in the window *is* the agent's mind at that moment.

## Why more context is not better

Context windows keep growing: hundreds of thousands of tokens is now normal, and a million is available. It is tempting to treat the window as free storage. It isn't.

**Attention is a budget.** A transformer relates every token to every other token. The more tokens there are, the thinner that attention is spread, and models see far fewer very long sequences in training than short ones. In practice, quality degrades gradually as context grows, well before the hard limit.

- **Context rot.** Chroma's 2025 study of 18 models found that performance falls as input length grows, even on simple retrieval tasks, and that plausible-looking distractors make it fall faster.
- **Lost in the middle.** Liu et al. (2023) showed that models use information at the start and end of a long context better than information buried in the middle.

Drew Breunig named four ways long contexts fail. You will meet all of them in real agents:

<div class="diagram">
<div class="diagram-title">Four ways long contexts fail</div>
<div class="diagram-grid cols-4">
  <div class="diagram-card red">
    <div class="card-icon">☣️</div>
    <div class="card-title">Poisoning</div>
    <div class="card-desc">A hallucination or a bad tool result enters the context and is treated as fact on every later turn.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🌀</div>
    <div class="card-title">Distraction</div>
    <div class="card-desc">History grows so long that the model repeats past actions instead of reasoning afresh.</div>
  </div>
  <div class="diagram-card yellow">
    <div class="card-icon">🧩</div>
    <div class="card-title">Confusion</div>
    <div class="card-desc">Irrelevant content, such as 80 tool definitions for a 3-tool task, steers choices the wrong way.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">⚔️</div>
    <div class="card-title">Clash</div>
    <div class="card-desc">Parts of the context contradict each other, such as an early wrong guess and a later correction.</div>
  </div>
</div>
</div>

The goal, then, is not *more* context but **the smallest set of high-signal tokens** that lets the model take the next step well.

## The economics: an agent re-reads everything

Agents are expensive in a way chatbots are not. On every step the whole context goes back to the model, but the model writes only a short tool call. The Manus team reported an input-to-output ratio of about **100 : 1** for their agent. Most of an agent's bill is *re-reading*.

**Prompt caching** is the fix. When consecutive calls share an identical prefix, the provider reuses the computation for that prefix (the *KV cache*) instead of recomputing it. Cached input tokens cost a fraction of normal input tokens (on Anthropic's API, cache reads are billed at a tenth of the base input price or less, depending on the model) and come back faster. For a long-running agent, the **cache hit rate** is one of the most important numbers you can track.

Caching works on exact prefixes, so it rewards discipline:

| Do | Don't |
|---|---|
| Keep the system prompt and tool list **byte-identical** across calls | Put a timestamp or request ID at the top of the system prompt |
| Make history **append-only** | Edit or reorder earlier messages |
| Serialise deterministically, for example JSON with sorted keys | Let dictionary order vary between calls |
| Put volatile content (today's date, the new question) **at the end** | Add or remove tools mid-run (mask them instead; see below) |

Here is a single agent step that caches the stable prefix and the growing history, then shows how much was served from cache:

```python
import os
import anthropic

client = anthropic.Anthropic()
MODEL = os.environ["AGENT_MODEL"]          # any current model ID from your provider

SYSTEM = open("system_prompt.md").read()   # frozen: no dates, no per-user data

def step(messages: list, tools: list):
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        # Breakpoint 1: the static prefix (tools + system prompt).
        system=[{"type": "text", "text": SYSTEM, "cache_control": {"type": "ephemeral"}}],
        tools=tools,                            # same tools, same order, every call
        # Automatic breakpoint on the last block: caches the growing history too.
        cache_control={"type": "ephemeral"},
        messages=messages,
    )
    u = response.usage
    print(f"from cache: {u.cache_read_input_tokens:,}  new: {u.input_tokens:,}")
    return response
```

> **Tip**: if `cache_read_input_tokens` stays at zero across turns, something in your prefix is changing. The usual culprits are a date in the system prompt, unsorted JSON, or a tool list built in a different order each time.

## Four moves: write, select, compress, isolate

LangChain's Lance Martin grouped context techniques into four moves. They make a useful checklist for any agent:

<div class="diagram">
<div class="diagram-title">The four moves of context engineering</div>
<div class="diagram-grid cols-4">
  <div class="diagram-card blue">
    <div class="card-icon">✍️</div>
    <div class="card-title">Write</div>
    <div class="card-desc">Save information <em>outside</em> the window: notes files, memory, the file system, a todo list.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🎯</div>
    <div class="card-title">Select</div>
    <div class="card-desc">Pull <em>in</em> only what this step needs: just-in-time retrieval, tool search, skills.</div>
  </div>
  <div class="diagram-card orange">
    <div class="card-icon">🗜️</div>
    <div class="card-title">Compress</div>
    <div class="card-desc">Shrink what is already there: clear old tool results, summarise, compact.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🧪</div>
    <div class="card-title">Isolate</div>
    <div class="card-desc">Give sub-tasks their own windows: subagents and sandboxes return only results.</div>
  </div>
</div>
</div>

### Select: load context just in time

The old pattern was to retrieve everything that might be relevant up front (classic RAG) and paste it in. Agents can do better, because they can fetch for themselves.

- **Just-in-time retrieval.** Keep lightweight references in context, such as file paths, URLs, record IDs and search queries, and let the agent load the content with tools when it needs it. A coding agent doesn't paste the repository into its prompt; it runs `ls`, `grep` and `read_file`. The file names, folder structure and timestamps are signals in themselves.
- **Hybrid loading.** Some context is worth having from the start. Claude Code, for example, loads the project's `CLAUDE.md` up front and discovers everything else by searching. Decide per item: always needed and small, or occasionally needed and large?
- **Agentic search vs. embeddings.** For code, a model running `grep` and reading files often beats vector search, because it can follow the trail. For large unstructured corpora, embedding search is still the right first step.
- **Progressive disclosure.** Show a summary first and the detail on demand. [Agent Skills](./06_tools_mcp_and_skills.md) keep only each skill's name and one-line description in context and load the full `SKILL.md` when it becomes relevant.
- **Tool search.** An agent connected to several MCP servers can easily carry 50,000+ tokens of tool definitions before it reads a single word of the task. Tool search keeps definitions out of context and lets the model search the catalogue, loading only what it needs. Anthropic reported cutting tool-definition tokens by about 85% this way, and tool-selection accuracy went *up* because there were fewer look-alike tools to confuse.

> **Warning**: don't add and remove tool definitions mid-run to save tokens. It breaks the prompt cache, and earlier turns may refer to tools that no longer exist. Instead, keep the list fixed and **mask** tools: restrict which ones the model may choose at this step (Manus does this by constraining decoding), or use tool search, which appends definitions rather than swapping them.

### Compress: keep the loop lean

Long tasks overflow any window eventually. Three techniques, from lightest to heaviest:

1. **Tool-result clearing.** Once the agent has acted on a tool result, it rarely needs the raw 5,000 tokens again. Replace old results with a stub such as `[result cleared; re-run read_file("src/app.py") if needed]`. This is the safest form of compression because nothing is paraphrased, and anything cleared can be fetched again. Anthropic's API offers it as *context editing*.
2. **Recitation.** On long tasks, models drift from the goal. Manus has the agent rewrite a `todo.md` at the end of the context every few steps, checking items off as it goes. That pushes the plan into the recent part of the window, where attention is strongest.
3. **Compaction.** When the context nears its limit (often at 70–80%), have the model summarise the conversation, then start a fresh window with the summary plus the last few turns verbatim. A good compaction keeps goals, decisions and the reasons for them, unresolved bugs, file paths and the next step, and drops raw tool output. Tune your compaction prompt for *recall* first (don't lose anything important), then for brevity.

A minimal compaction step, independent of any framework. Here `llm` and `last_complete_turns` stand in for your own helpers:

```python
COMPACT_PROMPT = """Summarise this agent transcript for your own future use.
Keep: the original goal, decisions made and why, files and resources touched,
open problems, the current plan and the very next step.
Drop: raw tool output that has already been acted on."""

def maybe_compact(messages: list, tokens_used: int, limit: int) -> list:
    if tokens_used < 0.8 * limit:
        return messages
    summary = llm(system=COMPACT_PROMPT, messages=messages)   # one extra model call
    recent = last_complete_turns(messages, n=3)   # never split a tool call from its result
    return [
        messages[0],                                           # the original task, verbatim
        {"role": "user", "content": f"<summary>\n{summary}\n</summary>"},
        *recent,
    ]
```

Several model APIs now do this server-side: you enable compaction and the API summarises older turns when a threshold is reached. If you use one, follow its rule for passing the compaction result back on later turns; dropping it silently loses the history.

> **Remember**: compaction is lossy. Anything the summary drops is gone for good. That is why many long-running agents combine it with the *write* move: the important things are already in files, so the summary can stay short.

### Write: keep memory outside the window

The context window is working memory. Anything that must survive compaction, a crash or a new session belongs somewhere else.

- **Structured note-taking.** The agent maintains a file such as `NOTES.md`, `progress.md` or a JSON task list, and reads it back when it resumes. Anthropic describes an agent playing Pokémon that kept precise tallies and maps across thousands of steps this way.
- **The file system as context.** Manus treats files as unlimited, persistent memory. A web page can be dropped from context as long as its URL stays, and a document as long as its path stays. Compression that can be undone is the safest kind.
- **Instruction files.** `CLAUDE.md`, `AGENTS.md` and similar files hold durable project knowledge (how to build, test and follow conventions), so the agent doesn't have to rediscover it every session.
- **Memory tools.** Some APIs give the model a memory directory it can read and write across sessions. [Chapter 7](./07_memory_systems.md) covers memory in depth.

### Isolate: give each job its own window

The most powerful compression is not to put things in the main context at all.

- **Subagents.** A subagent explores in its own clean context, possibly using tens of thousands of tokens, and returns a condensed result of a thousand or two. The main agent gets the conclusion without the clutter. This is the main reason multi-agent systems work, and it is covered in [Chapter 9](./09_multi_agent_systems.md) and [Chapter 10](./10_orchestration_engineering.md).
- **Sandboxes and code execution.** Large intermediate data, such as a 10 MB CSV or 200 search results, can stay in variables inside a sandbox. With *programmatic tool calling*, the model writes a script that calls tools, filters the results and returns only the final answer to the context.

## The system prompt at the right altitude

The system prompt is the part of the context you control most directly. There are two ways to get it wrong:

- **Too low:** brittle if-this-then-that rules that try to hard-code behaviour. They break on the first case you didn't foresee, and they are a maintenance burden.
- **Too high:** vague exhortations ("be helpful and thorough") that give the model nothing concrete to act on.

The right altitude is **specific enough to guide behaviour, general enough to let the model use judgement**. Practical habits:

- Organise it into sections (background, instructions, tool guidance, output format) using Markdown headings or XML tags.
- Start minimal with a strong model, run it, and add instructions only in response to failures you actually observed.
- Say *why*, not just *what*. "Never use ellipses, because a text-to-speech engine reads this" generalises better than "never use ellipses".

**Examples** are worth more than rules, but choose them carefully: a few diverse, canonical examples beat a long list of edge cases. In agent loops, beware of the opposite effect too. Manus found that when the context is full of near-identical past actions, the model starts imitating its own history. A little controlled variation in how actions and observations are written breaks the pattern.

## Try it: the context window playground

Change the task size and switch techniques on and off. Watch the window fill up, the cost add up, and the quality risk climb or fall.

<context-playground id="lab"></context-playground>

Things to try:

- Turn everything off and raise the number of steps. When does the window overflow?
- Turn on **prompt caching** alone. The window still fills, but what happens to cost?
- Add 40 tools, then turn on **tool search**.
- Combine **tool-result clearing** with **compaction** for a 150-step task.

## A context checklist for your agent

| Question | Good answer |
|---|---|
| What is in the window at step 1, and is each item earning its place? | A short system prompt, the tools this task needs, an instruction file, the task |
| What is your cache hit rate after the first few steps? | High. The prefix is stable and history is append-only |
| What happens at step 200? | Old tool results are cleared, and compaction runs at about 80% |
| Where does state live if the process dies? | In files: notes, a task list, git |
| How are large results handled? | They are stored outside context and referenced by path, ID or variable |
| Could a sub-task run in its own context? | Yes. Exploration goes to subagents, which return summaries |

## Key takeaways

- The context window is the agent's whole world on each step. Curate it deliberately, every turn.
- More context makes things worse past a point: context rot, lost-in-the-middle, and the four failure modes.
- Agents mostly *re-read*, so design for prompt caching: stable prefix, append-only history, volatile content last.
- Use the four moves: **write** state outside the window, **select** just in time, **compress** with clearing and compaction, and **isolate** sub-tasks in their own contexts.
- Write system prompts at the right altitude, and add rules only for failures you have seen.

## What's Next

Context engineering decides *what the model sees*. Next we look at *what it can do*: tools, how function calling works, MCP and Agent Skills.

**Next: [Chapter 6 — Tools, MCP & Skills →](./06_tools_mcp_and_skills.md)**

---

[← Previous: Chapter 4 — The Agent Loop](./04_the_agent_loop.md) · [Next: Chapter 6 — Tools, MCP & Skills →](./06_tools_mcp_and_skills.md)

*Last updated: December 2026*
