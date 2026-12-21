---
title: CodeRabbit reviews every pull request, and an AI review check gates the merge
status: accepted
date: 2026-12-18
updated: 2026-12-21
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
   when a pull request is opened, edited (so a retarget is judged against the new base) or pushed to, when a
   review is submitted, when CodeRabbit's own check run is created
   or completes, and by hand (`gh workflow run ai-review.yml -f pr=<n>`, the number written plainly). The rules, since
   18 Dec 2026 the same as Totum's (its ADR 248):
   - **Success** when CodeRabbit's check run on the head (app `coderabbitai`) concluded `success` with "Review
     completed" in its summary, or a `coderabbitai[bot]` review on the head carries both of CodeRabbit's full-review
     markers (`<!-- actionable-findings-layout:v1 -->` and "## Review comments"). A chat reply in a thread is also a
     review stamped with the head, so without the markers it does not count.
   - A `skipped` or rate-limited (`neutral`) run never counts, whatever its text.
   - **Pending** while a CodeRabbit run is unfinished, but only for its first 30 minutes (from `started_at`); an older
     one is taken as abandoned, so it cannot hold the pull request for ever. Then dispatch the job by hand.
   - Dependabot's pull requests pass only when Dependabot wrote every commit on them, every commit was read (the
     commit list stops at 250) and the commits read end at the head: CodeRabbit skips them by author, and they merge
     on Dewi's word anyway.
   - A pull request whose every changed file matches a `!` entry in `path_filters` (the lock file, the piano samples)
     passes, because CodeRabbit skips it with "No files to review" and posts nothing to wait for. Those entries are
     read from `.coderabbit.yaml` at the base commit, so a pull request cannot widen them to excuse itself. A renamed
     file must be excluded under both its new and its previous path.
   - **Neither exemption holds while another open pull request has the same head commit**: the status belongs to the
     commit, so an exemption judged on one pull request's diff would turn the other green too. Such a pull request
     needs a real CodeRabbit review. The open pull requests on the head are every open pull request
     (`pulls?state=open`, read to the last page) with the same head commit and another number;
     `commits/<sha>/pulls` is not used, because it leaves open pull requests out once the commit is on the default
     branch (CodeRabbit on totum #74). They are listed again just before an exemption's success is posted, and the
     exemption is withdrawn if one has appeared. They are listed once more just after it is posted, and the unexempted
     verdict is posted over the success if one has appeared, so another pull request's failure posted in between is
     not overwritten (CodeRabbit on totum #74). If that last listing or the post over it fails, the success stays up,
     so the job fails with an `::error::` that says so, never the usual "left pending" message.
   - **Pending first.** Every run posts pending ("Judging whether CodeRabbit has reviewed <sha>") on the head before
     judging: before any read when the event names the head (a pull request or review event, or a CodeRabbit check
     run that lists the pull request from this repository), otherwise just after the pull request is read. A run that
     then fails part-way, or hits an API error, leaves pending, never an earlier success, except for a failure after
     an exemption's success is posted (above). If posting pending itself
     fails, the job fails and the previous status stays. A fork gets no pending, as it gets no verdict. If the pull
     request has left the head the event named, its current head gets pending straight after the pull request is
     read, before anything else (CodeRabbit's finding on #20: a failed peer lookup first could leave an earlier
     success there), and then the open pull requests still on the event's head are judged again. That judgement runs
     on another pull request's job, so it never posts an exemption, only a review's success, pending or failure: a
     peer that retargets after its final read could otherwise get a stale exemption over its own run's failure. Its
     own runs, or a dispatch, post the exemption. Every attempt keeps the event's head, so a pull request that leaves
     it after its first read still has those peers judged, and when only an attempt's final read sees it leave (or
     close), the peers still there are collected then, so the last attempt cannot strand them (CodeRabbit on totum
     #74).
   - **Judged again when it moved.** The pull request is read again just before the verdict is posted; if its head or
     base moved meanwhile, nothing is posted for what was read, the head it moved to gets pending, and it is judged
     again, up to three attempts. A base can move without any event this workflow hears, so this retry is what settles
     it. One still moving after three attempts keeps its pending on the head it moved to (CodeRabbit on totum #74: the
     last attempt left that head with no status) until `gh workflow run ai-review.yml -f pr=<n>`.
   - Reviews are read to the last page, so a full review after more than 1000 others still counts.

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
  requests with the same head commit therefore share one `AI review` status, and the last one judged sets it: a
  review one earns shows on the other (the same commit was reviewed), and one's failure can hide the other's success.
  Exemptions no longer cross over: since 18 Dec 2026 neither the Dependabot nor the path-filter exemption is granted
  while another open pull request shares the head (decision 4). Still, avoid opening two pull requests on one head
  commit (a stacked pull request has its own head). Deciding once per head was tried on #19 (8b88587) and reverted:
  CodeRabbit's review of it found more corners than the case is worth here (more than 30 pull requests on a commit, a
  head already on `main`, parallel runs for the two pull requests, an open fork pull request on the head blocking the
  status).
- **Accepted residual races** (the same as Totum's ADR 248 and the AR repo's ADR 0006; a per-PR check run that would
  close them was not adopted for a one-owner repository):
  - A posted status has no expiry and names no base. A retarget re-runs the gate through `edited`, but a later change
    to the base branch's `path_filters` does not re-judge pull requests already exempted under the old ones: such a
    change is itself a reviewed pull request, and a dispatch re-judges any pull request.
  - A second pull request opened on a head that already shows an exemption's success shows that success until its own
    gate run, seconds later, posts pending and then failure for both.
  - Runs for different pull requests on the same commit are not serialised, and the commit status API has no
    compare-and-set, so another pull request's own non-green verdict posted between this run's last check and its
    exemption's success is overwritten by that success. The check just after the post then finds that pull request
    and posts the unexempted verdict over the success, but one the open list does not show yet, or a failed check or
    post there (which fails the job with an `::error::`), leaves the success up until that pull request's next event
    or a dispatch; one that merges in that gap merged unreviewed (CodeRabbit on totum #74, accepted: closing it needs
    compare-and-set or a per-PR check run). A pull request retargeted and retargeted back within one run's reads
    could be judged on the in-between diff, but each retarget queues a run for the same pull request behind this one,
    and the last judges the final state. When a CodeRabbit check names no pull request, its run is grouped by commit
    rather than by number, so it can overlap the pull request's own run; the next event, or a dispatch, re-judges it.
  - Recovering the other pull requests on a head this run marked pending is fail-closed, not complete (CodeRabbit on
    #20). Such a pull request stays pending when a later read fails before it is queued, or when it was already judged
    in this run and another pull request's stale head then marks it pending again. It is never left with a wrong
    success, and `gh workflow run ai-review.yml -f pr=<n>` for that pull request settles it.
  - Recovery judges a pull request at its current head, not the event's head it was found on, so one that has moved
    on and already had an exemption's success posted on its new head by its own run can be set to pending and then
    failure there (CodeRabbit on totum #74). This fails closed; its next event, or a dispatch, restores the exemption.
  - Closing the last other open pull request on a head does not re-judge the one left on it, so a pull request refused
    an exemption only because the head was shared stays at failure until its next event or a dispatch (CodeRabbit on
    totum #74). This fails closed.
- A Dependabot run's token is read-only unless the workflow's `permissions` widen it; this one asks for
  `statuses: write`. If a Dependabot pull request ever shows no `AI review` status, dispatch the job for it by hand.
- If CodeRabbit is down or its free tier changes, nothing merges until the `AI review` check is taken out of the
  ruleset; that is a `gh api` call on `repos/dewijones92/per-chordas-ad-astra/rulesets`, recorded here.
- The repository being public is now load-bearing: made private, the free tier gives only summaries and the check
  would never pass.
