# Production runtime

The runnable code from [Chapter 17 — Production & Runtime](../../17_production_and_runtime.md): an agent loop with the plumbing a real deployment needs.

| File | What it is |
|---|---|
| `runtime.py` | A loop with retries and timeouts, streamed output, a checkpoint after every step, resume after a crash, a step and dollar budget, and OpenTelemetry spans. About 100 lines. |
| `test_offline.py` | Runs the loop against a local fake API that streams. It crashes the agent mid-tool and resumes it, hits the budget, and checks the traces. No API key needed. |

## Run the tests

Requires Python 3.10+.

```bash
pip install anthropic opentelemetry-sdk
python test_offline.py
```

## Use it

```python
import runtime

def run_tool(name, args, call_id):
    ...  # use call_id as the idempotency key for anything with side effects

answer = runtime.run("ticket-1234", "Summarise this ticket ...", TOOLS, run_tool)
```

Run it again with the same task ID after a crash, and it resumes from `checkpoints/ticket-1234.json`. Set `AGENT_MODEL` first, and replace the placeholder rates in `PRICES` with your provider's current prices.

To see traces, register an OpenTelemetry tracer provider before the first model call. The Anthropic SDK then adds a span for every model call under the agent and tool spans that `runtime.py` creates.
