---
title: Deployment to the Pi and GitHub Pages
status: shipped
updated: 2026-12-29
---

# Deployment

See [ADR 0005](../adr/0005-ci-cd-to-the-pi.md), [ADR 0051](../adr/0051-changes-reach-main-through-pull-requests.md), [ADR 0006](../adr/0006-google-gate-is-the-auth.md) and [ADR 0031](../adr/0031-static-hosting-and-google-drive-storage.md).

## Static public site (GitHub Pages)

- URL: `https://dewijones92.github.io/per-chordas-ad-astra/` (built with `VITE_STORAGE_MODE=static` and `VITE_BASE_PATH=/per-chordas-ad-astra/`).
- Storage: IndexedDB in the browser immediately; optional sign-in with Google Drive (`drive.file` scope, `Per Chordas Ad Astra/` folder) when repository variable `GOOGLE_CLIENT_ID` is configured in GitHub Actions.
- Deployed by the `pages` job in `.github/workflows/ci.yml` on every merge to `main` after the gate passes. Changes reach `main` only through a pull request ([ADR 0051](../adr/0051-changes-reach-main-through-pull-requests.md)).
- Privacy policy: `apps/web/public/privacy.html` is copied into the build by Vite, so it is served at `https://dewijones92.github.io/per-chordas-ad-astra/privacy.html` (the Pi build carries it too, unused). The static top bar links to it. Google's OAuth consent screen is published "In production" with the home page `https://dewijones92.github.io/per-chordas-ad-astra/` and that privacy URL. Change what the static app stores, sends or asks Google for and you change the page and its "Last updated" date in the same commit. `e2e/static-mode.spec.ts` checks the link and the page.

## Personal Pi container

- Image: `ghcr.io/dewijones92/per-chordas-ad-astra` (amd64 + arm64), non-root uid 1000, tini, a healthcheck.
  It used 83 MiB of memory in a smoke test.
- Pi module: `~/code/dot-files/per-chordas-ad-astra/` (compose, `deploy.sh`, README).
- Pi state: `/var/lib/per-chordas-ad-astra/{data,secrets,state}`, never in git.
- URL: `https://per-chordas-ad-astra.333133333.xyz` (Google gate), plus a tile on privatearea.
- First CI deploy 2026-10-07 (`0.1.2`): healthy 20 s after the pull, 28 MiB in use; proven end to end in Dewi's
  signed-in Edge (a stroke drawn in the UI reached GitHub as its own commit about 22 s later).

Container environment: `DATA_REMOTE`, `DATA_SSH_KEY_FILE`, `DATA_KNOWN_HOSTS_FILE`, `TRUSTED_CIDRS`,
`COMMIT_IDLE_MS` (ms), `PUSH_RETRY_DELAYS_MS` (comma-separated ms), `GIT_AUTHOR_NAME/EMAIL`, `LOG_LEVEL`,
`PULL_EVERY_MS` (ms between looks for new commits on GitHub, 300000 when unset, 0 for never), `PULL_GAP_MS` (the least ms
between two looks when the library is opened, 60000 when unset; ADR 0061),
`OWNER_PERSON` (the owner's person key, e.g. `dewijones92`; unset = single user, ADR 0019),
`REPORTS_URL` (where recordings of a sound problem go; the image sets Totum's report box, so the container must share a Docker network
with `totum-crashlog`; empty = off, ADR 0063).

For more than one person (ADR 0019) the Pi's nginx block needs, in `location /`:
`auth_request_set $pcaa_email $upstream_http_x_auth_request_email;` and
`proxy_set_header X-Forwarded-Email $pcaa_email;` (oauth2-proxy already runs with `--set-xauthrequest`), and each
person's email on the gate's allowlist.

Uploads stream straight to disk with a running size cap (no multipart buffering): a 45 MB score peaked at
107 MB container memory (was 291 MB), and git stores big files without delta compression (`core.bigFileThreshold=4m`).
