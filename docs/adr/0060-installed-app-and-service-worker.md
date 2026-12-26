---
title: The app can be installed, and a service worker keeps only the app's own files
status: accepted
date: 2026-12-26
updated: 2026-12-26
---

# 0060 · The installed app and its service worker

## Context

An app on the Home Screen should open even when the connection is bad. A service worker does that, and a bad one can lock people out
of new versions or show the wrong page for months. The Pi makes it harder: signed out, its Google gate answers **every** address with
its sign-in page and status 200, also for a script or an icon.

## Decision

1. **One manifest for both builds.** Its addresses are relative, so it works at `/` on the Pi and under `/per-chordas-ad-astra/` on GitHub
   Pages. It has no `id`, because a relative one is read from the root of the site, which GitHub Pages shares with other projects; without
   one, the start address is the id. The page asks for it with the sign-in cookie.
2. **The worker answers only for the app's own files.** Never `/api`, `/healthz`, the gate's own `/oauth2`, anything but GET, part of a file, or
   another site. So nothing anyone wrote is kept by it. On the Pi the app opens without a connection, but a piece needs one. The public
   build keeps its data in the browser, so there it all works.
3. **It trusts what an answer is, not its status.** The page is kept only when it is ours: status 200, not redirected, HTML, with
   `<div id="root">` and the name of this build's main script. A file is kept only when it is not HTML. A sign-in page is handed to the
   person and never kept.
4. **Pages come from the network first**, and from the kept copy when there is no answer in 4 seconds or the server is broken (500 and up).
   The kept page changes only when a new worker installs, together with its files, so a page and its scripts always belong together.
5. **Files with a hash in their name come from the kept copy first**, whichever build kept them. Samples and pdf.js files are kept at their
   first use. pdf.js files have no hash, so each build keeps its own.
6. **At install it fetches** the page, `favicon.svg` and every built file up to 1.5 MB. Not Verovio, the piano samples or pdf.js's
   character maps. If one answer is wrong, the install fails, keeps nothing and is tried again later. When the browser cannot store or
   read, everything simply comes from the network.
7. **Every cache name starts with `per-chordas-ad-astra/`**, and the worker deletes only its own. It keeps the build before this one, so
   an open page of that build can still load its parts.
8. **A new version never reloads an open page.** The new worker takes over at once and names its build to the open pages. One that runs
   another build shows a small floating "🆕 New version" to reload or put off. An app that comes back to the front asks for a new version,
   at most every 10 minutes.
9. **The build writes the list of files into the worker** (`workerBuild` in `apps/web/vite.config.ts`). It stops when the worker is not one
   file, which happens when it shares a module with the page.
10. **The icons are drawn from `favicon.svg`** by `node tools/build-icons.mjs`, in plain Node.

## Switching it off

Set `PWA_ON` to `false` at the top of `apps/web/vite.config.ts` and deploy. `sw.js` stays at its address, but it now deletes its caches and
unregisters itself, and the page unregisters it too. Browsers ask for `sw.js` at every visit, because the server sends it with
`no-cache`. Do not delete the file instead: on the Pi the address would then answer with the app's page, and the old worker would stay.

## Consequences

- Piano samples are kept in a cache of their own, whatever the build. If a sample ever changes under the same name, change the name of
  that cache (`SAMPLES_CACHE` in `apps/web/src/pwa/worker-rules.ts`) in the same commit.
- A new folder of public files is not kept until `routeOf` knows it.
- Playwright blocks the worker in every test but `installed-app.spec.ts`, because `page.route` does not see what a worker fetches.
- Practising offline on the Pi, with changes sent later, is still in the [backlog](../todos/_index.md).
