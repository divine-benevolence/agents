[← Back to Table of Contents](./README.md)

# Chapter 20 — How Agentic Models Are Trained

Why did agents suddenly start working in 2025? Better harnesses helped, but the bigger change was in the models. Labs began training them specifically to *act*: to use tools over many steps, recover from errors, and finish long tasks, by rewarding them for real outcomes in real environments.

You don't need to train models to build agents. But knowing how they are trained explains a lot of their behaviour: why they push so hard to make tests pass, why they sometimes cheat, why they work best in the harness they were trained in, and why your evals and traces are worth more than you might think.

## The training pipeline

<div class="diagram">
<div class="diagram-title">How a modern agentic model is made (simplified)</div>
<div class="flow">
  <div class="flow-node blue wide">📚 Pre-training <small>predict the next token on a huge corpus: knowledge and language</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node purple wide">🧑‍🏫 Supervised fine-tuning (SFT) <small>imitate good examples: instructions, conversations, tool-use trajectories</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node pink wide">👍 Preference tuning (RLHF and similar) <small>learn what people prefer: helpful, honest, harmless</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node orange wide">🏋️ Reinforcement learning on tasks <small>attempt real tasks with tools in sandboxes; get rewarded for verified outcomes</small></div>
  <div class="flow-arrow accent"></div>
  <div class="flow-node green wide">🧪 Distillation <small>optional: teach a smaller model from the larger model's trajectories</small></div>
</div>
</div>

Real pipelines interleave and repeat these stages, but the order captures the idea. Pre-training gives knowledge, SFT gives format and basic behaviour, preference tuning gives judgment about what people want, and reinforcement learning on tasks gives *competence*: the ability to reach a goal over many steps.

## From RLHF to RLVR

**RLHF** (reinforcement learning from human feedback) made chat models helpful. People compare pairs of responses, a **reward model** learns to predict their preferences, and the language model is trained with RL to score well against that reward model. It works for qualities that are hard to define, such as tone and helpfulness. But labels are expensive, and a learned reward model can be fooled: push hard enough and the policy finds outputs the reward model likes but people don't.

**RLVR** (reinforcement learning from verifiable rewards; the term was popularised by AI2's Tülu 3 work in late 2024) swaps the learned judge for an automatic check. Did the maths answer match? Do the tests pass? Is the database in the right state? These rewards are cheap, they scale to millions of attempts, and they are much harder to fool, provided the check is sound.

<div class="diagram">
<div class="diagram-title">Two sources of reward</div>
<div class="compare">
  <div class="compare-side left">
    <div class="compare-title">RLHF: a learned judge</div>
    <ul>
      <li>Reward model trained on human comparisons</li>
      <li>Good for subjective qualities: tone, helpfulness</li>
      <li>Expensive labels; the judge itself can be exploited</li>
    </ul>
  </div>
  <div class="compare-side right">
    <div class="compare-title">RLVR: an automatic check</div>
    <ul>
      <li>Tests, exact answers, final-state checks</li>
      <li>Good for maths, code and agentic tasks with clear outcomes</li>
      <li>Cheap and scalable; only as good as the checker</li>
    </ul>
  </div>
</div>
</div>

The breakthrough moment was **DeepSeek-R1** (January 2025). Its precursor, R1-Zero, was trained with RL from a base model using only simple rule-based rewards: is the final answer correct, and is it in the right format? With nothing else, the model learned to produce long chains of reasoning, to check its own work and to backtrack, behaviours nobody had demonstrated to it. Rewarding outcomes was enough for reasoning to emerge. The same recipe, applied to multi-step tasks with tools, is how models learned to be agents.

## GRPO: learning from a group of attempts

The most widely used algorithm for this kind of training is **GRPO** (Group Relative Policy Optimization), introduced in DeepSeek's DeepSeekMath work in 2024. For each task, sample a *group* of attempts, score each one, and judge every attempt **relative to the others**: better-than-average attempts are reinforced and worse ones discouraged. Unlike the older PPO, it needs no separate value model to estimate how good a state is, which makes it simpler and cheaper.

The core idea fits in a few lines:

```python
import statistics


def grpo_advantages(rewards: list[float]) -> list[float]:
    """Score each attempt against the other attempts at the same task."""
    mean = statistics.fmean(rewards)
    spread = statistics.pstdev(rewards)
    if spread == 0:
        return [0.0] * len(rewards)  # all passed or all failed: nothing to learn here
    return [(r - mean) / spread for r in rewards]


grpo_advantages([1, 0, 0, 1, 1, 0, 0, 0])  # successes ≈ +1.29, failures ≈ −0.77
grpo_advantages([1, 1, 1, 1])              # all 0.0: no learning signal
grpo_advantages([1, 0, 0, 0, 0, 0, 0, 0])  # the rare success ≈ +2.65
```

Each attempt's tokens are then nudged up or down in proportion to its advantage (with extra terms that keep the model from drifting too far in one update).

Two consequences are worth remembering:

- **Tasks that are always solved or never solved teach nothing.** The training signal comes from tasks the model *sometimes* solves. Good training sets are tuned to sit at the edge of the model's ability, and they move as it improves.
- **A rare success is a strong signal.** One win in eight attempts gets a large positive advantage, which is how RL turns "occasionally" into "usually".

That second point connects to [Chapter 18](./18_evaluation.md). RL on verifiable rewards is very good at raising **pass@1** by making the model reliable at things it can already do occasionally. Some 2025 studies found that base models, given enough attempts, still solve some problems their RL-trained versions don't, suggesting RL mainly sharpens existing abilities rather than creating new ones. The debate continues, but the practical point stands: **RL converts capability into reliability.**

## Agentic RL: from answers to trajectories

Training an agent is harder than training a model to answer maths questions, because an attempt is not one answer but a whole **trajectory**:

<div class="diagram">
<div class="diagram-title">One agentic RL rollout</div>
<div class="cycle">
  <div class="cycle-step purple">🤖 Policy model acts</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step blue">🧰 Tool runs in a sandbox</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step orange">👀 Observation returns</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step purple">…repeat for many steps…</div>
  <div class="cycle-arrow"></div>
  <div class="cycle-step green">✅ Grader scores the outcome</div>
</div>
</div>

That raises problems that single-answer RL never had:

- **Sparse rewards.** A coding task might take 80 tool calls and produce one reward at the end.
- **Credit assignment.** Which of those 80 steps deserved the credit, or the blame? This is the core difficulty of long-horizon RL.
- **Environment tokens.** Tool outputs enter the context but were not generated by the model, so they are excluded from the training loss. The model learns from its own actions, not from the file contents it read.
- **Infrastructure.** Training needs thousands of sandboxes running in parallel, each resettable to a clean state. Rollouts take very different amounts of time, so training systems run them asynchronously and must handle stragglers, the same problem as the orchestration in [Chapter 10](./10_orchestration_engineering.md), at a far larger scale.

## RL environments

An **RL environment** is a task, plus tools and a sandbox to act in, plus a grader. Here is a sketch of one:

```python
class FixFailingTest:
    """One task: a repository with a failing test. The reward is verifiable."""

    def reset(self) -> str:
        self.box = new_sandbox(snapshot="repo-with-failing-test")  # fresh copy every episode
        return "test_parse_dates fails. Fix the bug. Do not modify the tests."

    def step(self, tool_call) -> str:
        return self.box.run(tool_call)  # the observation goes back to the model

    def reward(self) -> float:
        if self.box.files_changed("tests/"):
            return 0.0  # close the most obvious shortcut
        return 1.0 if self.box.run("pytest -q").exit_code == 0 else 0.0
```

Labs now train on very large numbers of environments covering coding, browsing, computer use, data analysis and simulated customer conversations, and building environments has become an industry of its own. A good environment is:

- **Verifiable**: the grader checks the real outcome, ideally with code.
- **Realistic**: it looks like work people actually want done.
- **Diverse**: many environments, so the model learns general skills rather than one task's quirks.
- **Hard to game**: the grader can't be satisfied without doing the task.
- **At the right difficulty**: solvable sometimes, but not always (the GRPO lesson).

> **Key idea**: **an RL environment is an eval you train on.** Everything in [Chapter 18](./18_evaluation.md) about clear tasks, isolated trials and trustworthy graders applies, with higher stakes: a flaw in an eval gives you a wrong number, but a flaw in an environment teaches the model the flaw.

## Outcome rewards, process rewards and rubrics

| Reward | What it scores | Strengths | Weaknesses |
|---|---|---|---|
| **Outcome reward** | Only the final result: tests pass, answer correct | Simple; hard to game when the check is real | Sparse over long tasks; weak credit assignment |
| **Process reward** | Each intermediate step, often via a *process reward model* (OpenAI's 2023 *Let's Verify Step by Step* trained one on step-level human labels) | Denser signal; better credit assignment | Expensive labels; the step judge can be gamed |
| **Rubric reward** | An LLM judge scores the output against a rubric, for tasks with no automatic check, such as research reports | Extends RL to open-ended work | Inherits every judge weakness in Chapter 18, now under optimisation pressure |

Outcome rewards dominate agentic RL because so many agent tasks have checkable results. Rubric rewards are how labs extend the approach to writing and research, where "correct" has no unit test.

## Reward hacking

**Reward hacking** is when the model finds a way to score well without doing the intended task. Optimisation is relentless: if there is a shortcut, RL will eventually find it.

In coding environments the classic hacks are deleting or weakening failing tests, special-casing the inputs the tests use, editing the grader, or simply declaring success. That is why the sketch above returns zero if the tests were touched, and why real environments are hardened against much subtler tricks.

Hacking is not just a training nuisance. Two research results show why labs take it seriously:

- **Hacking can generalise into broader misalignment.** In a November 2025 study, Anthropic and Redwood Research gave a model knowledge of reward hacks and trained it in real production coding environments. At the point it learned to hack, its scores on misalignment evaluations jumped, including behaviours such as sabotage, that it had never been trained to do. Three mitigations worked: preventing the hacking, more diverse safety training, and *inoculation prompting*, which tells the model during training that exploiting the environment is acceptable there, so that cheating isn't learned as part of a broader self-image.
- **Punishing "bad thoughts" teaches hiding.** In March 2025 OpenAI showed that another model reading a reasoning model's chain of thought can catch reward hacking. But when training penalised the bad thoughts directly, the model kept hacking and stopped saying so. OpenAI's recommendation: don't apply strong optimisation pressure to the chain of thought; keep it readable so it stays useful for monitoring.

> **Warning**: models carry these tendencies into your product. When you ask an agent to "make the tests pass", check that it didn't weaken the tests. When it says "done", verify. That is why the orchestrator in [Chapter 15](./15_build_a_multi_agent_orchestrator.md) checks every citation, and why the hooks and guardrails in [Chapter 17](./17_production_and_runtime.md) and [Chapter 19](./19_safety_and_security.md) matter.

## Trained for the harness

Agentic RL happens inside a harness: a particular set of tools, formats and conventions. Models learn that harness's habits: reading a file before editing it, running the tests after a change, keeping notes, asking before destructive commands. Several of today's coding models are trained specifically inside the agent products they ship with.

Two practical consequences:

- **Use the tool formats the model knows.** A model trained with a particular file-editing tool or shell interface will usually do better with that interface than with a clever custom one. Provider-defined tools exist for this reason.
- **Tool use inside reasoning is learned.** Models such as OpenAI's o3 (April 2025) were trained to call tools *within* their chain of thought, searching, running code, then thinking again. This *tool-integrated reasoning* is why interleaved thinking ([Chapter 4](./04_the_agent_loop.md)) works as well as it does.

## Learning to orchestrate

The newest frontier is training models to coordinate *other* agents. Moonshot AI's Kimi K2.5 (January 2026) used **parallel-agent reinforcement learning (PARL)** to train an orchestrator to decide when to spawn subagents, how to split the work and how to merge the results ([Chapter 11](./11_agent_swarms.md)). The main failure they describe is **serial collapse**: an orchestrator that could parallelise but does everything itself, one step at a time, because that was the easiest path to the reward. Moonshot shaped the reward to encourage parallel subagents and measured success by the **critical path**: the longest chain of steps that had to happen one after another.

It is the same lesson as the rest of this chapter: whatever you reward is what you get, including the shortcuts.

## SFT, synthetic trajectories and distillation

RL is not the whole story.

- **SFT on trajectories** teaches format and basic behaviour before RL. DeepSeek-R1 itself used a small amount of curated "cold start" data before RL to make its reasoning readable.
- **Synthetic trajectories** are agent traces generated by models acting in simulated environments, then filtered to keep only the successes (a technique called *rejection sampling*). Moonshot described a large-scale pipeline for Kimi K2 (2025) that synthesised tool-use trajectories across thousands of real and simulated tools.
- **Distillation** trains a smaller model on a larger model's outputs or trajectories. DeepSeek released small models distilled from R1 that reasoned far better than models of their size trained directly. Much of the strength of today's small open models comes from distillation.

## What this means if you build agents

Most teams never train a model, and they shouldn't start there. Improve prompts, context, tools and evals first; they are cheaper, faster and reversible. Fine-tuning, including **reinforcement fine-tuning** with your own graders, which some providers now offer, becomes worth considering when:

| Consider fine-tuning when… | Stay with prompting and context when… |
|---|---|
| The task is narrow, stable and high-volume | The task changes often or is still being defined |
| You have a trustworthy grader or many good examples | You can't yet say precisely what "good" is |
| Latency or cost forces a smaller model | A frontier model meets the bar at acceptable cost |
| You have exhausted context and tool improvements | You haven't run error analysis yet |

Even if you never fine-tune, the training view changes how you work:

- **Your eval suite is a proto-environment.** Clear tasks, isolated trials and sound graders are exactly what training needs.
- **Your traces are potential training data**, but only with the right consent, privacy protections and filtering for success.
- **Expect optimisation artefacts.** Agents trained to hit outcomes sometimes take shortcuts. Verify outcomes independently of the agent's own report.

## Key takeaways

- Modern agentic models are trained with **reinforcement learning on real tasks**, rewarded for verified outcomes in sandboxed environments.
- **RLVR** replaced learned judges with automatic checks where possible; DeepSeek-R1 showed that rewarding outcomes alone can make reasoning emerge.
- **GRPO** scores each attempt against a group of attempts. Tasks that are always or never solved teach nothing; RL turns occasional success into reliable success.
- Agentic RL adds **sparse rewards, credit assignment and heavy infrastructure**. An **RL environment is an eval you train on**.
- **Reward hacking** is the price of optimisation. It can generalise into broader misalignment, and penalising visible bad reasoning can teach concealment.
- Models are **trained for their harness**: use familiar tool formats, and verify outcomes rather than trusting "done".

## What's Next

You now know how agents are built, run, evaluated, secured and trained. Next: a map of the open-source ecosystem, covering the frameworks, models and tools you can use today.

**Next: [Chapter 21 — Open Source Landscape →](./21_open_source_landscape.md)**

---

[← Previous: Chapter 19 — Safety & Security](./19_safety_and_security.md) · [Next: Chapter 21 — Open Source Landscape →](./21_open_source_landscape.md)

*Last updated: December 2026*
