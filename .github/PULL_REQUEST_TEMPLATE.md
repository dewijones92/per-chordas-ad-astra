## What

<!-- What this PR changes, in a few lines. Emojis welcome. If it stacks on another PR, say which and the merge order. -->

## Why

<!-- The request, idea or bug behind it. Link the ADR, feature doc or todo. -->

## How it was checked

<!-- The commands you ran and what they showed: pnpm quick, the changed flow's e2e spec, a screenshot of the changed screen. -->

## 📸 Evidence

<!-- What is true now, one line each, for CI to prove. The cheapest proof that would catch the mistake is enough. Or one line: No evidence needed: the reason.
- grow-widens (test "part of a test's name"): what should be true
- grow-strip-whole (screenshot): what should be on the screen. The id is the name of the picture: page.screenshot({ path: 'evidence/grow-strip-whole.png' }) in an e2e test.
-->

## Checklist

- [ ] A bug fix has a test that was seen to fail first
- [ ] `pnpm quick` passed, plus `pnpm e2e e2e/<spec>.ts` for a changed flow
- [ ] Docs true again in the same commit: feature doc, ADR, todos, test map, `updated:` dates
- [ ] Visible text is in both files of `apps/web/src/strings/` (English and Mandarin) and starts with an emoji
- [ ] A changed screen was looked at (a picture CI made, or described)
- [ ] The same change was checked in its siblings: Score, Both and Notes views; library and piece page; both people
- [ ] No new code comments; the why is in the commits, this description and the ADRs
- [ ] `review-pr` reviewed the latest commit, and every finding was fixed or answered
