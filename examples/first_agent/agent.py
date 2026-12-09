"""A research assistant that answers questions about a folder of markdown files.

    python agent.py path/to/docs       # e.g. the root of this guide

Every answer cites its sources as [file:line], and the citations are checked.
"""
import json
import os
import re
import sys
from pathlib import Path

import anthropic

# ---- Step 1: tools ----------------------------------------------------------
DOCS = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
NOTES = Path("notes")
MAX_RESULT_CHARS = 12_000


def resolve_doc(path: str) -> Path:
    """Map a model-supplied path to a real document, or explain what to do instead."""
    doc = (DOCS / path).resolve()
    if not doc.is_relative_to(DOCS) or doc.suffix != ".md" or not doc.is_file():
        raise ValueError(f"{path!r} is not a document here. Use search_docs to find one.")
    return doc


def search_docs(query: str) -> str:
    try:
        pattern = re.compile(query, re.IGNORECASE)
    except re.error:  # not a valid regex: search for the literal text
        pattern = re.compile(re.escape(query), re.IGNORECASE)
    hits = []
    for doc in sorted(DOCS.rglob("*.md")):
        for n, line in enumerate(doc.read_text(errors="replace").splitlines(), 1):
            if pattern.search(line):
                hits.append(f"{doc.relative_to(DOCS).as_posix()}:{n}: {line.strip()[:160]}")
            if len(hits) == 30:
                return "\n".join(hits) + "\n[stopped at 30 matches: use a more specific query]"
    return "\n".join(hits) or "No matches. Try a synonym, or fewer words."


def read_doc(path: str, start: int, end: int) -> str:
    lines = resolve_doc(path).read_text(errors="replace").splitlines()
    start = max(1, start)
    end = min(len(lines), end, start + 299)  # at most 300 lines per call
    shown = "\n".join(f"{n:5}  {lines[n - 1]}" for n in range(start, end + 1))
    if end < len(lines):
        shown += f"\n[lines {start}-{end} of {len(lines)}. Read on from line {end + 1}.]"
    return shown


def save_note(title: str, text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "note"
    NOTES.mkdir(exist_ok=True)
    (NOTES / f"{slug}.md").write_text(f"# {title}\n\n{text}\n")
    return f"Saved notes/{slug}.md"


def schema(**props: str) -> dict:
    """A strict JSON Schema whose properties are all required."""
    types = {"str": "string", "int": "integer"}
    return {"type": "object", "additionalProperties": False, "required": list(props),
            "properties": {k: {"type": types[v]} for k, v in props.items()}}


TOOLS = [
    {"name": "search_docs", "strict": True, "input_schema": schema(query="str"),
     "description": "Search every document for a word, phrase or regex (case-insensitive). "
                    "Returns up to 30 matching lines as 'file:line: text'."},
    {"name": "read_doc", "strict": True, "input_schema": schema(path="str", start="int", end="int"),
     "description": "Read lines start..end of one document (at most 300 per call), with "
                    "line numbers. Read around a search hit before relying on it."},
    {"name": "save_note", "strict": True, "input_schema": schema(title="str", text="str"),
     "description": "Save a markdown note for the user. Only when the user asks for one."},
]
IMPLEMENTATIONS = {"search_docs": search_docs, "read_doc": read_doc, "save_note": save_note}
NEEDS_APPROVAL = {"save_note"}  # anything that changes the world asks first

# ---- Step 2: instructions ---------------------------------------------------
SYSTEM = """You are a research assistant for a collection of markdown documents.
Answer only from what the documents say.

- Search first, then read the passages you will rely on.
- Cite every claim as [file:line], for example [04_the_agent_loop.md:42].
- If the documents don't answer the question, say so plainly. Never guess.
- Keep answers short: a direct answer first, then the supporting detail.
- Save a note only when the user asks you to."""

# ---- Step 3: the agent loop -------------------------------------------------
client = anthropic.Anthropic()
MODEL = os.environ["AGENT_MODEL"]


def ask_user(name: str, args: dict) -> bool:
    return input(f"  Allow {name}({json.dumps(args)[:80]})? [y/N] ").strip().lower() == "y"


def run_tool(block, approve, log) -> dict:
    log(f"  → {block.name}({json.dumps(block.input)[:100]})")
    try:
        if block.name in NEEDS_APPROVAL and not approve(block.name, block.input):
            raise PermissionError("The user declined. Don't retry; continue without it.")
        output = IMPLEMENTATIONS[block.name](**block.input)
        return {"type": "tool_result", "tool_use_id": block.id,
                "content": output[:MAX_RESULT_CHARS]}
    except Exception as exc:  # errors go back to the model, which can recover
        return {"type": "tool_result", "tool_use_id": block.id,
                "content": f"{type(exc).__name__}: {exc}", "is_error": True}


def run_turn(messages: list, approve=ask_user, log=print, max_steps: int = 15):
    """Answer the last user message. Returns (answer, usage) and extends `messages`."""
    usage = {"steps": 0, "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0}
    for _ in range(max_steps):
        response = client.messages.create(
            model=MODEL, max_tokens=8000, system=SYSTEM, tools=TOOLS, messages=messages,
            cache_control={"type": "ephemeral"},  # re-reads of the history cost much less
        )
        u = response.usage  # cached input is reported separately from new input
        usage["steps"] += 1
        usage["input_tokens"] += (u.input_tokens + (u.cache_creation_input_tokens or 0)
                                  + (u.cache_read_input_tokens or 0))
        usage["cached_tokens"] += u.cache_read_input_tokens or 0
        usage["output_tokens"] += u.output_tokens
        messages.append({"role": "assistant", "content": response.content})

        if response.stop_reason == "tool_use":
            calls = [b for b in response.content if b.type == "tool_use"]
            messages.append({"role": "user", "content": [run_tool(b, approve, log) for b in calls]})
            continue
        if response.stop_reason == "pause_turn":
            continue
        answer = "".join(b.text for b in response.content if b.type == "text")
        if response.stop_reason == "max_tokens":
            answer += "\n[The answer was cut off at the token limit.]"
        elif response.stop_reason == "refusal":
            answer = "The model declined to answer this."
        return answer, usage
    return f"Stopped after {max_steps} steps without an answer. Try a narrower question.", usage

# ---- Step 4: check the citations --------------------------------------------
CITATION = re.compile(r"\[([^\[\]:]+\.md):(\d+)(?:-\d+)?\]")


def check_citations(answer: str) -> list[str]:
    """Return problems with the answer's citations; an empty list means they all check out."""
    cited = CITATION.findall(answer)
    if not cited:
        return ["the answer cites no sources"]
    problems = []
    for path, line in cited:
        try:
            length = len(resolve_doc(path).read_text(errors="replace").splitlines())
        except ValueError:
            problems.append(f"{path} does not exist")
            continue
        if not 1 <= int(line) <= length:
            problems.append(f"{path} has no line {line}")
    return problems

# ---- Step 5: a conversation -------------------------------------------------
def main():
    print(f"Researching {DOCS}. Ask a question, or press Enter to quit.")
    messages, spent = [], {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0}
    while question := input("\nyou> ").strip():
        messages.append({"role": "user", "content": question})
        answer, usage = run_turn(messages)
        for key in spent:
            spent[key] += usage[key]
        print(f"\nagent> {answer}")
        if problems := check_citations(answer):
            print(f"  ⚠ Check these citations: {'; '.join(problems)}")
        print(f"  ({usage['steps']} steps. Session: {spent['input_tokens']:,} input tokens, "
              f"{spent['cached_tokens']:,} of them cached; {spent['output_tokens']:,} output)")


if __name__ == "__main__":
    main()
