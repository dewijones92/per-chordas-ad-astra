# AGENTS.md

Entry point for anyone, human or agent, working on per-chordas-ad-astra. Start here.

1. **[`CLAUDE.md`](CLAUDE.md)**: the binding project context. Decisions, the quality bar, architecture,
   commands, deployment and the gotchas already paid for. Read it first.
2. **[`docs/`](docs/README.md)**: living documentation with YAML frontmatter.
   - [`docs/spec.md`](docs/spec.md): what the app is, and the behaviours that must never break.
   - [`docs/architecture.md`](docs/architecture.md): how the pieces fit, and where each fact lives.
   - [`docs/features/`](docs/features/_index.md): one doc per feature.
   - [`docs/adr/`](docs/adr/_index.md): architecture decision records.
   - [`docs/todos/`](docs/todos/_index.md): the backlog.
   - [`docs/tests/`](docs/tests/_index.md): the testing strategy and what each e2e flow covers.

## Keep the docs current (part of "done")

A change is not done until the docs that describe it are true again, in the same commit:

- Ship or change a feature → update its `docs/features/<name>.md`.
- Make, change or reverse a decision → create, update or supersede its ADR in `docs/adr/`.
- Start, finish or drop backlog work → update `docs/todos/_index.md`.
- Add or move test coverage → update `docs/tests/_index.md`.

Bump each touched doc's `updated:` date. `pnpm preflight` checks the frontmatter, the indexes and every relative
Markdown link.

## How a change reaches main

Through a pull request, never a direct push ([ADR 0051](docs/adr/0051-changes-reach-main-through-pull-requests.md)).
Work on a branch, run `pnpm quick` (plus a changed flow's e2e spec), push the branch, and open a pull request
from [the template](.github/PULL_REQUEST_TEMPLATE.md). Comment `@coderabbitai review` on it (and again after each
push), then deal with every CodeRabbit comment: fix what holds up, reply to the rest, resolve the thread
([ADR 0052](docs/adr/0052-coderabbit-reviews-every-pull-request.md)). It merges when `Gate (lint, types, unit, e2e)`,
`pr-quality` and `AI review` are green and every thread is resolved; the merge deploys.
