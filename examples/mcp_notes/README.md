# MCP notes server

The runnable code from [Chapter 6 — Tools, MCP & Skills](../../06_tools_mcp_and_skills.md): a small MCP server over a folder of markdown notes, and an agent that uses it.

| File | What it is |
|---|---|
| `notes_server.py` | An MCP server with three tools (`search_notes`, `read_note`, `delete_note`) and a `notes://{name}` resource. `delete_note` asks the user to confirm through elicitation. |
| `mcp_agent.py` | An agent loop that lists the server's tools, passes them to the model, and routes tool calls back to the server. |
| `test_offline.py` | Tests for the server, run in memory and over stdio. No API key needed. |
| `notes/` | Sample notes. |

## Run it

Requires Python 3.10+.

```bash
pip install "mcp[cli]>=2" anthropic
python test_offline.py                # check the server works

mcp dev notes_server.py               # explore it in the MCP Inspector (needs Node.js)

ant auth login                        # or: export ANTHROPIC_API_KEY=...
export AGENT_MODEL=<a model ID that supports tool use>
python mcp_agent.py                   # ask the agent a question about the notes
```

To use the server from an MCP host such as an IDE or a coding agent, add it as a **stdio** server with the command `python /absolute/path/to/notes_server.py`.
