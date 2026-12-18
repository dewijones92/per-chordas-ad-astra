---
title: CodeRabbit reviews every pull request, and an AI review check gates the merge
status: accepted
date: 2026-12-18
updated: 2026-12-18
---

# 0052 · CodeRabbit reviews every pull request

## Context

Since ADR 0051 every change reaches `main` through a pull request, gated by CI and `pr-quality`, and Claude merges its
own pull requests once they are green. Nothing reads the change with fresh eyes before it merges: no person reviews,
because Dewi is the only one who could and an author cannot approve their own pull request. On 18 Dec 2026 Dewi asked
for an AI reviewer on the pull requests of all three of his app repos (this one, Totum and the language app), free,
acting as a gate. CodeRabbit is free for public repositories, and this one is public. Totum added it first, the same
morning; the traps below were found there.

## Decision

1. **CodeRabbit reviews every pull request**, set up by `.coderabbit.yaml` at the repo root: British English, the
   `chill` profile, no poem or sequence diagrams, drafts reviewed too, `CLAUDE.md` and `AGENTS.md` as its code
   guidelines, a note per area of the repo (web, shared, server, the Drive helper, tests, e2e, ADRs, docs, workflows),
   and the lock file and piano samples left out. It is told never to ask for code comments. The linters CI already runs
   (eslint) and the prose and YAML linters are off; shellcheck, actionlint, zizmor, gitleaks and hadolint stay on. The
   file is checked against CodeRabbit's JSON schema before it is pushed, because CodeRabbit falls back to its defaults
   on a broken file without saying so.
2. **The CodeRabbit GitHub app is installed on Dewi's account for this repository only.** Installing it is Dewi's
   step: it grants a third party access to the repository and needs his authenticator code.
3. **A repository with fewer than 10 stars gets no automatic reviews**, so every review is asked for: Claude comments
   `@coderabbitai review` on each pull request it opens and again after each push. The review takes a few minutes.
4. **The `AI review` check (`.github/workflows/ai-review.yml`) is required by the "Protect main" ruleset**, beside the
   gate and `pr-quality` (ADR 0051 decision 2). It runs when a pull request is opened or pushed to and when a review is
   submitted, and passes only when CodeRabbit has reviewed the pull request's latest commit: a review by
   `coderabbitai[bot]` on that commit, or CodeRabbit's own check run on it saying "Review completed". When CodeRabbit
   finds nothing it may post no review, so then the job is re-run once its check run says "Review completed".
   Dependabot's pull requests pass it at once: CodeRabbit skips them by author, and they merge on Dewi's word anyway.
   So does a pull request whose every changed file matches a `!` entry in `path_filters` (the lock file, the piano
   samples), because CodeRabbit skips it with "No files to review" and posts nothing to wait for; the job reads those
   entries from `.coderabbit.yaml` on the base branch, so a pull request cannot widen them to excuse itself
   (CodeRabbit's review of this ADR's own pull request found the gap).
5. **CodeRabbit's own `CodeRabbit` check is not required.** When it does not review, that check concludes "skipped",
   and GitHub counts a skipped required check as passed, so it would gate nothing.
6. **Every CodeRabbit comment is dealt with before the merge.** Its inline comments are review threads, and the
   ruleset already requires every thread resolved. Claude reads each comment in full and treats it as a hypothesis to
   check against the code: what holds up is fixed (a bug with a test seen to fail first), what does not gets a reply
   saying why, and then the thread is resolved. A fix pushed means another review asked for.
7. **The configuration applies only once it is on `main`.** A pull request opened earlier is reviewed with
   CodeRabbit's defaults and says "No configuration file from this repository applied".

## Consequences

- Each pull request waits for CodeRabbit as well as CI's gate; the review takes minutes and the gate about 15, so it
  rarely adds to the wait. Answering its comments is new work on every pull request.
- A pull request can no longer merge on green CI alone: Claude's merge (ADR 0051 decision 3) now also needs the review
  of the latest commit and every thread resolved.
- If CodeRabbit is down or its free tier changes, nothing merges until the `AI review` check is taken out of the
  ruleset; that is a `gh api` call on `repos/dewijones92/per-chordas-ad-astra/rulesets`, recorded here.
- The repository being public is now load-bearing: made private, the free tier gives only summaries and the check
  would never pass.
