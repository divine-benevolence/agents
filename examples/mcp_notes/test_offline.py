"""Offline tests for the notes MCP server: no API key, no network.

Run: python test_offline.py
"""
import asyncio
import logging
import shutil
import sys
from pathlib import Path

from mcp import Client
from mcp.client.stdio import StdioServerParameters
from mcp.types import ElicitResult

import notes_server

HERE = Path(__file__).parent
NOTES = HERE / "notes"
logging.disable(logging.CRITICAL)  # the server logs failed calls; keep the output clean


def answer(action: str, confirm: bool = False):
    """An elicitation callback that plays the user."""
    async def callback(context, params):
        if action == "accept":
            return ElicitResult(action="accept", content={"confirm": confirm})
        return ElicitResult(action=action)
    return callback


async def delete_with(action: str, confirm: bool = False):
    shutil.copy(NOTES / "oncall.md", NOTES / "scratch.md")
    try:
        async with Client(notes_server.mcp, elicitation_callback=answer(action, confirm)) as client:
            result = await client.call_tool("delete_note", {"name": "scratch.md"})
        return result, (NOTES / "scratch.md").exists()
    finally:
        (NOTES / "scratch.md").unlink(missing_ok=True)


async def main():
    async with Client(notes_server.mcp) as client:
        tools = {t.name: t for t in (await client.list_tools()).tools}
        assert set(tools) == {"search_notes", "read_note", "delete_note"}
        assert tools["search_notes"].annotations.read_only_hint is True
        assert tools["delete_note"].annotations.destructive_hint is True
        assert "answer" not in tools["delete_note"].input_schema["properties"]  # filled by elicitation

        found = await client.call_tool("search_notes", {"query": "PAGERDUTY"})
        assert found.structured_content == {"result": ["oncall.md"]}, found

        escaped = await client.call_tool("read_note", {"name": "../notes_server.py"})
        assert escaped.is_error and "search_notes" in escaped.content[0].text

        note = await client.read_resource("notes://deploys.md")
        assert note.contents[0].text.startswith("# Deploys")
    print("tools, path check and resource: ok")

    result, exists = await delete_with("accept", confirm=True)
    assert not result.is_error and not exists
    result, exists = await delete_with("accept", confirm=False)
    assert "did not confirm" in result.content[0].text and exists
    result, exists = await delete_with("decline")
    assert result.is_error and exists
    print("elicitation (confirm, refuse, decline): ok")

    stdio = StdioServerParameters(command=sys.executable, args=[str(HERE / "notes_server.py")])
    async with Client(stdio) as client:
        found = await client.call_tool("search_notes", {"query": "roll back"})
        assert found.structured_content == {"result": ["deploys.md"]}
    print("stdio transport: ok")


if __name__ == "__main__":
    asyncio.run(main())
    print("all tests passed")
