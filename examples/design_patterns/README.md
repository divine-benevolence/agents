# Agentic design patterns

The runnable code from [Chapter 16 — Agentic Design Patterns](../../16_agentic_design_patterns.md).

| File | What it is |
|---|---|
| `patterns.py` | Six workflow patterns as small functions around one model call: prompt chaining with a gate, routing, sectioning, voting, orchestrator-workers, evaluator-optimizer, and a guardrail that runs in parallel. |
| `approval_graph.py` | Human in the loop with a durable pause: a LangGraph graph that stops for approval and resumes later. |
| `test_offline.py` | Runs every pattern against a fake model that answers by rule. No API key, no cost. |

## Run it

Requires Python 3.10+.

```bash
pip install anthropic
python test_offline.py                # check every pattern, offline

ant auth login                        # or: export ANTHROPIC_API_KEY=...
export AGENT_MODEL=<a capable model ID>
export FAST_MODEL=<a cheaper model ID>    # optional: routing and guardrails use it
python -i patterns.py                 # then try: refine("Write a tagline for a bakery", "Under 8 words")

pip install langgraph
python approval_graph.py              # pause for approval, then resume
```
