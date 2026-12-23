---
title: Changes reach main through pull requests, gated by CI and a protected branch
status: accepted
date: 2026-12-17
updated: 2026-12-23
---

# 0051 · Changes reach main through pull requests

## Context

Until 17 Dec 2026 every change was pushed straight to `main`, and each push deployed to the Pi once CI's gate passed
(ADR 0005). The gate kept a red commit off the Pi, but not out of `main`: a batch that failed it sat unpushed on a
laptop for five days (the 12 Dec batch, whose Other hand tests and format check were red). `main` had no protection,
so a force-push or a deletion would have gone through.

Dewi's outdoor AR proof of concept already works the other way: every change arrives as a pull request, `main` is
protected by a ruleset, and a `pr-quality` check runs beside the build. On 17 Dec 2026 Dewi asked for the same flow
here, with these choices:

- changes go through pull requests, not direct pushes;
- **emojis stay**: unlike the AR repo, nothing bans them in titles, descriptions, commits, docs or code, because
  visible text here must start with one (ADR 0017); commit messages keep their plain-sentence style, not
  Conventional Commits;
- Claude merges its own pull requests once CI is green.

## Decision

1. **Every change is a pull request into `main`.** Related work shares one, with a commit for each step (until 23 Dec 2026:
   one for each feature or fix). It is opened from a branch that passed `pnpm quick` (plus the changed flow's e2e spec). The PR template's checklist is this repo's own
   quality bar (test seen red first, docs in the same commit, strings in `strings.ts` with an emoji, the changed screen
   looked at, siblings checked, no new comments).
2. **`main` is protected by a ruleset named "Protect main"**, the same rules as the AR repo: no deletion, no
   force-push, changes only through a pull request with every review thread resolved, and two required checks:
   `Gate (lint, types, unit, e2e)` from `ci.yml` and `pr-quality`. No approving review is required, because Dewi is the
   only person who could give one and GitHub does not let an author approve their own pull request. A third required
   check, `AI review`, was added on 18 Dec 2026: it needs a review of the latest commit (ADR 0052). Since 23 Dec 2026 the
   title check comes from the shared rules too and is called `pr-quality / pr-quality`, and open threads block only when a
   person started them.
3. **Claude merges once the checks are green, with a rebase merge.** Each feature still reaches the Pi on its own,
   without waiting for Dewi. A rebase keeps the "tests (red)" commit and its fix as separate commits on `main`, which
   a squash would fold into one. Dewi can merge or close any pull request himself.
4. **Merging deploys, exactly as a push did.** `ci.yml` is unchanged: on a pull request it runs only the gate; the
   image, Pages and Pi deploy jobs still run only for `main`.
5. **`pr-quality` checks only what the gate cannot see: the pull request's own words.** A title that is a Conventional
   Commit (since 23 Dec 2026; before that, at least 10 characters) and a description of at least 40 characters of its own, not counting headings, HTML comments, code
   blocks or checklist lines, so an untouched template fails. It runs on `edited` too, so fixing the description
   re-runs it without re-running the gate. It comes from the
   shared rules (ADR 0052).
6. **The AR repo's file checks moved into preflight, so they run before a push as well as in CI.** `tools/preflight.mjs`
   now also fails on a tracked or untracked file over 5 MB, on a secret, key or local environment file by name
   (`.env`, `.env.*` except `.env.example`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `id_rsa` and
   its kin), and on a relative Markdown link to a path that does not exist (links in code are skipped). The AR repo's
   YAML check is not copied: `prettier --check` already parses every YAML file and fails on one that does not parse.
7. **Dependabot opens update pull requests** for npm packages and GitHub Actions, weekly on Monday at 08:00 London
   time, at most five each; npm minor and patch updates are grouped into one pull request. TypeScript gets patch
   updates only, because it is pinned to 6.0.x (typescript-eslint supports `<6.1`). `@types/node` gets no major
   updates, because its major follows the Node version in `.nvmrc` (24); Dependabot's first run offered 26 and the
   gate failed on it. Each update goes through the same gate. **Dependabot's pull requests are not Claude's own**, so
   decision 3 does not cover them: they merge on Dewi's word (corrected 17 Dec 2026; the first version of this ADR said
   Claude merges them once green, which Dewi had not agreed).
8. **CODEOWNERS names Dewi for every path**, as in the AR repo. With no required review it only sets who GitHub asks.

## Consequences

- A red commit can no longer reach `main`, not only the Pi.
- Shipping a feature takes one more step (open the pull request, wait for green, merge), and the wait is CI's full
  gate, about 15 minutes. `pnpm quick` before the push still catches most failures in about a minute.
- The ruleset lives in GitHub's settings, not in this repo. Changing it is a `gh api` call on
  `repos/dewijones92/per-chordas-ad-astra/rulesets`; this ADR is the record of what it should say.
