# Multi-agent orchestrator

The complete code from [Chapter 15 — Build a Multi-Agent Orchestrator](../../15_build_a_multi_agent_orchestrator.md).

A lead agent splits a question about a codebase into a task graph. Workers explore the
code in parallel with read-only tools, and the lead writes a cited report from
their findings.

## Run it

```bash
pip install anthropic             # Python 3.10+
ant auth login                    # or: export ANTHROPIC_API_KEY=...
export LEAD_MODEL=...             # a strong model for planning and synthesis
export WORKER_MODEL=...           # a faster, cheaper model for workers
python orchestrator.py "How does authentication work, and where is it weakest?" path/to/project
```

Each run appends a JSON line per event to `trace.jsonl` in the current directory.

## Test it without an API key

```bash
python test_offline.py
```

A scripted fake replaces the API client, so the test spends nothing. It covers
plan validation, parallel scheduling, refusals, cascading skips, timeouts with
retry, tool errors, path sandboxing and citation checks.
