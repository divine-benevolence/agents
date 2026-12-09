# Research assistant: your first agent

The complete code from [Chapter 14 — Build Your First Agent](../../14_build_your_first_agent.md).

The agent answers questions about a folder of markdown files, such as this guide. It
searches, reads the passages it needs and cites every claim as `[file:line]`. Then
the program checks that each citation points at a real line.

| File | What it is |
|---|---|
| `agent.py` | The agent: three tools, a system prompt, the loop, a citation checker and a chat REPL. About 180 lines, built on the raw Messages API. |
| `eval.py` | Five questions about this guide, each run three times, graded by code. |
| `test_offline.py` | Tests the loop with a scripted fake model. No API key, no cost. |
| `sdk_agent.py` | The same assistant on the Claude Agent SDK. It uses the SDK's built-in `Read`, `Grep` and `Glob` tools, with a hook that keeps them inside the docs folder. |

## Run it

Requires Python 3.10+.

```bash
pip install anthropic
python test_offline.py                # check everything works, offline

ant auth login                        # or: export ANTHROPIC_API_KEY=...
export AGENT_MODEL=<a model ID that supports tool use>
python agent.py ../..                 # ask questions about this guide
python eval.py ../..                  # run the eval (15 agent runs)
```

Notes the agent saves, after you approve them, go to `notes/` in the current directory.

## The SDK version

```bash
pip install claude-agent-sdk
python sdk_agent.py ../.. "What is the lethal trifecta?"
```
