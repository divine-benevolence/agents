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
