---
title: An agent reviews every pull request, by the rules all of Dewi's repositories share
status: accepted
date: 2026-12-18
updated: 2026-12-23
---

# 0052 · An agent reviews every pull request

## Context

Nobody but Dewi could review a pull request here, and an author cannot approve their own. On 18 Dec 2026 CodeRabbit became the
reviewer, with a gate of our own that waited for it. Its free tier allows about one review an hour, so changes queued, and the
gate had been copied into three repositories, each with its own fixes.

## Decision

- Since 23 Dec 2026 the review, the gate and the title check come from
  [semel-scriptum-ubique-valet](https://github.com/dewijones92/semel-scriptum-ubique-valet). Its README is the one description
  of them. This repo holds only what calls it: the two workflow files, the evidence step in `ci.yml` and the switch
  `.github/evidence.json`.
- `review-pr <number>` starts a separate agent that reads the change and posts a typed review. The required `AI review` status
  passes when the latest commit has one and nothing that blocks is open.
- CodeRabbit may still review. Nothing waits for it.
- `.github/evidence.json` switches on the evidence check: a pull request claims what is true now, the gate job keeps the test
  results and pictures that show it, and the reviewer judges each claim. A claim that is not proven blocks. A small change
  says `No evidence needed: <reason>`.

## Consequences

- A change to the rules is made once, there, and applies here on the next pull request.
- Pull request titles are Conventional Commits, such as `fix: …`, because the shared check asks for it. Commit messages stay
  plain sentences (ADR 0051).
- The gate that lived in `tools/`, its tests and its accepted races are in this file's history.
