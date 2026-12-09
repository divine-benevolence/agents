"""Evaluate the research assistant on questions about this guide.

    python eval.py ../..       # the guide's root folder; makes a few dozen API calls

Each case runs several times, because one run tells you little (Chapter 18).
"""
import agent

CASES = [
    {"question": "What does pass^k measure, and how does it differ from pass@k?",
     "cite": ["18_evaluation.md"], "mention": ["all"]},
    {"question": "What are the three parts of the lethal trifecta?",
     "cite": ["19_safety_and_security.md"], "mention": ["private", "untrusted"]},
    {"question": "Which transport do local MCP servers use?",
     "cite": ["06_tools_mcp_and_skills.md"], "mention": ["stdio"]},
    {"question": "How many times more tokens than a chat did Anthropic's multi-agent "
                 "research system use?",
     "cite": ["09_multi_agent_systems.md", "10_orchestration_engineering.md"], "mention": ["15"]},
    {"question": "What does the guide say about quantum error correction?", "abstain": True},
]
ABSTAIN_PHRASES = ("don't", "do not", "doesn't", "does not", "no information", "not covered",
                   "not mention", "isn't covered", "is not covered")


def grade(case: dict, answer: str) -> list[str]:
    """Return the checks this answer failed; an empty list is a pass."""
    text = answer.lower()
    if case.get("abstain"):
        return [] if any(p in text for p in ABSTAIN_PHRASES) else ["should say it doesn't know"]
    failed = [f"citation problem: {p}" for p in agent.check_citations(answer)]
    if not any(doc in answer for doc in case["cite"]):
        failed.append(f"should cite one of {case['cite']}")
    failed += [f"should mention {word!r}" for word in case["mention"] if word not in text]
    return failed


def main(trials: int = 3):
    all_passed = 0
    for case in CASES:
        outcomes = []
        for _ in range(trials):
            messages = [{"role": "user", "content": case["question"]}]
            answer, _ = agent.run_turn(messages, approve=lambda *a: False, log=lambda *a: None)
            outcomes.append(grade(case, answer))
        passed = sum(not failed for failed in outcomes)
        all_passed += passed == trials
        print(f"{passed}/{trials}  {case['question'][:70]}")
        for failed in outcomes:
            if failed:
                print(f"       ✗ {'; '.join(failed)}")
    print(f"\npass^{trials} (every trial passed): {all_passed}/{len(CASES)} cases")


if __name__ == "__main__":
    main()
