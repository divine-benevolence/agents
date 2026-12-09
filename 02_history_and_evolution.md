[← Back to Table of Contents](./README.md)

# Chapter 2 — History & Evolution

> *"The best way to predict the future is to invent it."*
> — Alan Kay

## How we got here

The idea of machines that reason and act is as old as AI itself. What changed is that large language models finally made it *work*: first in demos, then in research, and by 2025 in products that people use for hours a day. This chapter traces that path and the lessons each stage left behind.

<div class="diagram">
<div class="diagram-title">From rules to reasoning to teams</div>
<div class="timeline">
  <div class="timeline-item">
    <div class="timeline-year">1966</div>
    <div class="timeline-title">ELIZA</div>
    <div class="timeline-desc">Joseph Weizenbaum's pattern-matching chatbot. No reasoning, just rules, but it showed how readily people talk to machines.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">1970s–80s</div>
    <div class="timeline-title">Expert systems</div>
    <div class="timeline-desc">Hand-written if–then rules (MYCIN, XCON). Useful in narrow domains, but brittle and expensive to maintain.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">1987–1995</div>
    <div class="timeline-title">Belief–Desire–Intention (BDI)</div>
    <div class="timeline-desc">Bratman's theory of practical reasoning, turned into agent architectures by Rao and Georgeff. Ideas about goals, plans and commitments that still echo in agent design.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2017</div>
    <div class="timeline-title">The Transformer</div>
    <div class="timeline-desc">"Attention Is All You Need": the architecture behind every modern LLM, and so behind every modern agent.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2022</div>
    <div class="timeline-title">Chain-of-thought and ReAct</div>
    <div class="timeline-desc">Prompting models to reason step by step improved hard tasks. ReAct interleaved reasoning with actions (tool calls) and observations: the pattern behind nearly every agent since.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2023</div>
    <div class="timeline-title">Tools, function calling and the AutoGPT moment</div>
    <div class="timeline-desc">Toolformer showed models can learn to use tools. OpenAI added function calling in June. AutoGPT and BabyAGI went viral and exposed the limits of unbounded autonomy. Voyager and Generative Agents showed skills, memory and reflection.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2024</div>
    <div class="timeline-title">Frameworks, agent–computer interfaces and reasoning models</div>
    <div class="timeline-desc">LangGraph, CrewAI and AutoGen spread. SWE-agent showed that tool design for agents matters as much as the model. OpenAI's o1 introduced reasoning models. Anthropic shipped computer use (October) and open-sourced MCP (November), and published <em>Building Effective Agents</em>.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2025</div>
    <div class="timeline-title">The year of agents</div>
    <div class="timeline-desc">DeepSeek-R1 showed reasoning emerging from RL on verifiable rewards. Coding agents (Claude Code, Codex, Cursor's agent) and deep-research agents went mainstream. Agent SDKs from OpenAI, Google and Anthropic, the A2A protocol, Agent Skills and AGENTS.md arrived. "Context engineering" became a discipline. In December the Agentic AI Foundation formed to steward open standards.</div>
  </div>
  <div class="timeline-item">
    <div class="timeline-year">2026</div>
    <div class="timeline-title">Long horizons, teams and swarms</div>
    <div class="timeline-desc">Agents work for hours across many context windows. Trained orchestrators run swarms of subagents (Kimi K2.5's PARL), and coding tools add agent teams. MCP goes stateless and A2A joins the AAIF. METR measures agent time horizons doubling every few months.</div>
  </div>
</div>
</div>

## Lessons from the AutoGPT era

AutoGPT (2023) was one of the fastest-growing open-source projects ever. It also taught lessons that shaped everything after it:

1. **Unbounded autonomy fails.** Agents looped, repeated themselves and burned money without making progress. Every serious harness now has step limits, budgets and stop conditions.
2. **Long-horizon planning was the weak point.** Models were good at single steps and poor at holding a plan together. That drove work on planning ([Chapter 8](./08_planning_and_reasoning.md)), and later on training models for long tasks ([Chapter 20](./20_training_agentic_models.md)).
3. **Hallucinations become actions.** A chatbot's hallucination is an annoyance. An agent's hallucination is a deleted file or a wrong email. Grounding, verification and sandboxes followed.
4. **Humans belong at the critical points.** The systems that worked kept people in the loop for high-stakes decisions.

The field swung from "fully autonomous" to **agentic workflows**: controlled autonomy, with code owning the control flow. As models became more capable and reliable, the pendulum swung partly back. Today's coding agents run autonomously for long stretches, but inside sandboxes, with permissions, tests and checkpoints.

## Why agents work now

Four things had to come together:

<div class="diagram">
<div class="diagram-title">The ingredients of working agents</div>
<div class="diagram-grid cols-2">
  <div class="diagram-card accent">
    <div class="card-icon">🔧</div>
    <div class="card-title">Reliable tool calling</div>
    <div class="card-desc">Models emit structured tool calls that match a schema, so code can execute them safely and feed results back.</div>
  </div>
  <div class="diagram-card purple">
    <div class="card-icon">🏋️</div>
    <div class="card-title">Models trained to act</div>
    <div class="card-desc">Reasoning models, then reinforcement learning on real multi-step tasks, taught models to plan, use tools, recover from errors and finish.</div>
  </div>
  <div class="diagram-card blue">
    <div class="card-icon">🧰</div>
    <div class="card-title">Better harnesses</div>
    <div class="card-desc">Context engineering, agent-friendly tools, memory, sandboxes and evals: the engineering around the model.</div>
  </div>
  <div class="diagram-card green">
    <div class="card-icon">🔌</div>
    <div class="card-title">Open protocols</div>
    <div class="card-desc">MCP, A2A, AGENTS.md and Agent Skills let tools, agents and know-how plug together instead of being rebuilt for each system.</div>
  </div>
</div>
</div>

## How agent design evolved

<div class="diagram">
<div class="diagram-title">2023 vs. 2026</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">2023: the dream</div>
    <ul>
      <li>"Set it and forget it" autonomy</li>
      <li>One prompt-driven agent does everything</li>
      <li>Free-form plans, no guardrails</li>
      <li>Bigger context = better</li>
      <li>Impressive demos, unreliable in practice</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">2026: the practice</div>
    <ul>
      <li>Long autonomous runs inside sandboxes, with checkpoints</li>
      <li>Simple single agents by default; teams when the work splits</li>
      <li>Verifiable tasks: tests, checks, evals</li>
      <li>Curated context: every token earns its place</li>
      <li>Production systems with tracing, budgets and security</li>
    </ul>
  </div>
</div>
</div>

## Key papers and essays

If you want to go to the sources, these shaped modern agents:

| Work | Year | Key contribution |
|-------|------|-----------------|
| [Chain-of-Thought Prompting](https://arxiv.org/abs/2201.11903) | 2022 | Step-by-step reasoning improves hard tasks |
| [ReAct](https://arxiv.org/abs/2210.03629) | 2022 | Interleaving reasoning, actions and observations: the core agent loop |
| [Toolformer](https://arxiv.org/abs/2302.04761) | 2023 | Models learning when and how to call tools |
| [Reflexion](https://arxiv.org/abs/2303.11366) | 2023 | Agents improving through verbal self-reflection on failures |
| [Generative Agents](https://arxiv.org/abs/2304.03442) | 2023 | Memory, reflection and planning produce believable behaviour |
| [Tree of Thoughts](https://arxiv.org/abs/2305.10601) | 2023 | Searching over several reasoning paths |
| [Voyager](https://arxiv.org/abs/2305.16291) | 2023 | A lifelong learner that writes and stores its own skills as code |
| [LLMCompiler](https://arxiv.org/abs/2312.04511) | 2023 | Planning tool calls as a parallel task graph |
| [CodeAct](https://arxiv.org/abs/2402.01030) | 2024 | Code as the agent's action space |
| [SWE-agent](https://arxiv.org/abs/2405.15793) | 2024 | Agent–computer interfaces: tools designed for models |
| [τ-bench](https://arxiv.org/abs/2406.12045) | 2024 | Simulated users, policies and the pass^k reliability metric |
| [Magentic-One](https://arxiv.org/abs/2411.04468) | 2024 | An orchestrator with task and progress ledgers |
| [Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents) | 2024 | Workflows vs. agents, and the case for simplicity |
| [DeepSeek-R1](https://arxiv.org/abs/2501.12948) | 2025 | Reasoning emerging from RL with verifiable rewards |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657) | 2025 | The MAST taxonomy of multi-agent failures |
| [Measuring AI Ability to Complete Long Software Tasks](https://arxiv.org/abs/2503.14499) | 2025 | METR's time-horizon metric |
| [CaMeL](https://arxiv.org/abs/2503.18813) | 2025 | Defeating prompt injection by design |

## Key takeaways

- The ingredients of agents are old (goals, plans, actions), but LLMs made them practical, and **ReAct's reason–act–observe loop** became the core pattern.
- The AutoGPT era taught that **unbounded autonomy fails**; limits, verification and humans at critical points followed.
- Agents work now because of **reliable tool calling, models trained to act, better harnesses and open protocols**.
- The frontier in 2026 is **long horizons and coordination**: agents that work for hours, and teams and swarms of agents.

## What's Next

With the history in place, let's open up a modern agent and look at its parts.

**Next: [Chapter 3 — Anatomy of an Agent →](./03_anatomy_of_an_agent.md)**

---

[← Previous: Chapter 1 — What Are Agents?](./01_what_are_agents.md) · [Next: Chapter 3 — Anatomy of an Agent →](./03_anatomy_of_an_agent.md)

*Last updated: December 2026*
