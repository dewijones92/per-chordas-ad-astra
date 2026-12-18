## What

<!-- What this PR changes, in a few lines. Emojis welcome. If it stacks on another PR, say which and the merge order. -->

## Why

<!-- The request, idea or bug behind it. Link the ADR, feature doc or todo. -->

## How it was checked

<!-- The commands you ran and what they showed: pnpm quick, the changed flow's e2e spec, a screenshot of the changed screen. -->

## Checklist

- [ ] A bug fix has a test that was seen to fail first
- [ ] `pnpm quick` passed, plus `pnpm e2e e2e/<spec>.ts` for a changed flow
- [ ] Docs true again in the same commit: feature doc, ADR, todos, test map, `updated:` dates
- [ ] Visible text lives in `apps/web/src/strings.ts` and starts with an emoji
- [ ] A changed screen was looked at (screenshot attached or described)
- [ ] The same change was checked in its siblings: Score, Both and Notes views; library and piece page; both people
- [ ] No new code comments; the why is in the commits, this description and the ADRs
- [ ] CodeRabbit reviewed the latest commit, and every comment was fixed or answered, then resolved
