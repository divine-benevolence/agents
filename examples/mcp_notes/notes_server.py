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
