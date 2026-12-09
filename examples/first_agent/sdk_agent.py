"""The same research assistant on the Claude Agent SDK, using its built-in file tools.

    python sdk_agent.py path/to/docs "What is the lethal trifecta?"
"""
import asyncio
import os
import sys

from claude_agent_sdk import ClaudeAgentOptions, HookMatcher, ResultMessage, query

from agent import DOCS, SYSTEM, check_citations


async def stay_in_docs(hook_input, tool_use_id, context):
    """PreToolUse hook: the built-in tools can reach any file, so fence them in."""
    args = hook_input["tool_input"]
    paths = [args.get("file_path") or args.get("path") or "."]
    if hook_input["tool_name"] == "Glob":
        paths.append(args.get("pattern", "."))  # an absolute pattern searches anywhere
    if all((DOCS / p).resolve().is_relative_to(DOCS) for p in paths):
        return {}  # no objection
    return {"hookSpecificOutput": {
        "hookEventName": "PreToolUse", "permissionDecision": "deny",
        "permissionDecisionReason": "Only the documents folder can be read."}}


options = ClaudeAgentOptions(
    model=os.environ["AGENT_MODEL"],
    system_prompt=SYSTEM,
    cwd=DOCS,
    tools=["Read", "Grep", "Glob"],          # read-only built-ins: no edits, no shell
    allowed_tools=["Read", "Grep", "Glob"],  # run them without asking
    hooks={"PreToolUse": [HookMatcher(matcher="Read|Grep|Glob", hooks=[stay_in_docs])]},
    max_turns=15,
)


async def main(question: str):
    async for message in query(prompt=question, options=options):
        if isinstance(message, ResultMessage):
            print(message.result)
            if problems := check_citations(message.result or ""):
                print(f"  ⚠ Check these citations: {'; '.join(problems)}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[2]))
