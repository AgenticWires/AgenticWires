<p align="center">
  <img src="logo/AgenticWires-logo-kit/svg/agenticwires-logo-horizontal-copper.svg" alt="AgenticWires" width="320">
</p>

<h3 align="center">Agent skills and subagents for developers</h3>

<p align="center">
  <a href="https://agenticwires.github.io/AgenticWires/">Website</a> ·
  <a href="https://github.com/AgenticWires/Orchestrate">Orchestrate</a> ·
  <a href="https://github.com/AgenticWires/SkillsReferences">SkillsReferences</a> ·
  <a href="https://github.com/AgenticWires/ExpressiveCode">ExpressiveCode</a>
</p>

A GitHub organization where each repository does one job: skills and subagents that make agent workflows efficient. They run on agent harnesses with native subagent and skill discovery, such as Claude, Codex, Cursor, OpenRouter and ZCode.

## Repositories

| Repository | What it does |
|---|---|
| [**Orchestrate**](https://github.com/AgenticWires/Orchestrate) | Create plans, orchestrate execution, save tokens. 12 subagents and 10 skills. No model is hard-wired: a complexity tier on each definition lets any harness pick the cheapest model that fits the task. |
| [**SkillsReferences**](https://github.com/AgenticWires/SkillsReferences) | Create and update skills with documented optimizations. Orchestrate audits its definitions against 31 rules drawn from 44 sources. |
| [**ExpressiveCode**](https://github.com/AgenticWires/ExpressiveCode) | Write and refactor code as expressive lines, any language or framework. |

The [website](https://agenticwires.github.io/AgenticWires/) lists every public repository of the organization, read live from GitHub.

## Pay for the work, not the conversation

Each task goes to the narrowest subagent in a fresh context, so you only spend tokens on the role that does the job.

```mermaid
flowchart TD
  A["planning-implementations (skill)"] -->|creates and persists| B[plan]
  B --> C["orchestrating-plans (skill)"]
  C -->|dispatches one phase each| D["phase-executor (subagent)"]
  D -.->|called on demand| E["build-doctor, test-runner, code-reviewer"]
```

## Install Orchestrate

You never need to clone the repository. Needs Node.js 22.20 or later, and a harness with support for the Agent Skills spec.

```sh
# the skills
npx skills add AgenticWires/Orchestrate

# the subagents
curl -fsSL https://raw.githubusercontent.com/AgenticWires/Orchestrate/1.x/install-agents.sh | sh
```

The script copies `agents/` into `~/.agents/agents` and overwrites the installed files without asking. Read it first; `--dry-run` shows what would change. Subagent definitions need translating into whatever your harness records, so ask your agent to adapt them:

> Read the subagent definitions in ~/.agents/agents. Translate each one into the format my harness records for subagents, and save them where my harness looks for them. Keep every role and its complexity tier. When you finish, report what you changed.

## This repository

It holds the source of the [website](https://agenticwires.github.io/AgenticWires/): a static page published with GitHub Pages. Titles and descriptions of the repositories come from the GitHub API when the page loads, so a new repository needs no rebuild. `scripts/snapshot.mjs` refreshes the saved fallback list; `node --test tests/` runs the data-layer tests.

Brand files are in [`logo/AgenticWires-logo-kit`](logo/AgenticWires-logo-kit). The files in `assets/` are the design kit of [taste-skill](https://github.com/Leonxlnx/taste-skill) by Leonxlnx, used under its MIT license (see [LICENSE](LICENSE)).
