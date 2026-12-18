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
4. **The `AI review` commit status is required by the "Protect main" ruleset**, beside the gate and `pr-quality`
   (ADR 0051 decision 2). The job "Set the AI review status" (`.github/workflows/ai-review.yml`, running
   `tools/ai-review-gate.mjs`) posts it on the pull request's head commit as success, pending or failure. It runs
   when a pull request is opened or pushed to, when a review is submitted, when CodeRabbit's own check run is created
   or completes, and by hand (`gh workflow run ai-review.yml -f pr=<n>`, the number written plainly). The rules, since
   18 Dec 2026 the same as Totum's (its ADR 248):
   - **Success** when CodeRabbit's check run on the head (app `coderabbitai`) concluded `success` with "Review
     completed" in its summary, or a `coderabbitai[bot]` review on the head carries both of CodeRabbit's full-review
     markers (`<!-- actionable-findings-layout:v1 -->` and "## Review comments"). A chat reply in a thread is also a
     review stamped with the head, so without the markers it does not count.
   - A `skipped` or rate-limited (`neutral`) run never counts, whatever its text.
   - **Pending** while a CodeRabbit run is unfinished, but only for its first 30 minutes (from `started_at`); an older
     one is taken as abandoned, so it cannot hold the pull request for ever. Then dispatch the job by hand.
   - Dependabot's pull requests pass only when Dependabot wrote every commit on them and every commit was read (the
     commit list stops at 250): CodeRabbit skips them by author, and they merge on Dewi's word anyway.
   - A pull request whose every changed file matches a `!` entry in `path_filters` (the lock file, the piano samples)
     passes, because CodeRabbit skips it with "No files to review" and posts nothing to wait for. Those entries are
     read from `.coderabbit.yaml` at the base commit, so a pull request cannot widen them to excuse itself.

   History: the first version (18 Dec 2026 morning) was a job named `AI review` that counted any `coderabbitai[bot]`
   review on the head. On this ADR's own pull request (#18) CodeRabbit's second review hit the free review limit, and
   the job still went green on its thread reply, so the fix commit merged without a full review. Totum's gate, built
   the same day, had the stricter rules above; this repo took them, as a commit status so a check-run event can set it.
   CodeRabbit's review of #18 also found that a pull request touching only filtered files could never pass, now fixed.
   `reviews.auto_review.base_branches: ['.*']` lets CodeRabbit review a pull request stacked on another branch.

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
- The free tier limits how many reviews run in a while; a review asked for past the limit is skipped with "Review limit
  reached" and the status stays failed until a later `@coderabbitai review` is answered.
- A pull request from a fork gets no status at all, because its token cannot post one, so it cannot merge until the
  ruleset is relaxed for it.
- The gate is a process guard, not a security boundary: on `pull_request` the pull request's own copy of the script
  runs with `statuses: write`, so anyone who can push a branch here could post the status themselves (as they could
  have edited the old job to pass). Only Dewi and Claude push here.
- **Each pull request is judged on its own, as in Totum, but a commit status belongs to the commit.** Two open pull
  requests with the same head commit therefore share one `AI review` status, and the last one judged sets it: a review
  or path-filter exemption one earns can show on the other, and one's failure can hide the other's success. Avoid it by
  never opening two pull requests on one head commit (a stacked pull request has its own head). Deciding once per head
  was tried on #19 (8b88587) and reverted: CodeRabbit's review of it found more corners than the case is worth here
  (more than 30 pull requests on a commit, a head already on `main`, parallel runs for the two pull requests, an open
  fork pull request on the head blocking the status).
- A Dependabot run's token is read-only unless the workflow's `permissions` widen it; this one asks for
  `statuses: write`. If a Dependabot pull request ever shows no `AI review` status, dispatch the job for it by hand.
- If CodeRabbit is down or its free tier changes, nothing merges until the `AI review` check is taken out of the
  ruleset; that is a `gh api` call on `repos/dewijones92/per-chordas-ad-astra/rulesets`, recorded here.
- The repository being public is now load-bearing: made private, the free tier gives only summaries and the check
  would never pass.
