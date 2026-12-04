---
title: The Pi's Google gate is the only authentication
status: accepted
date: 2026-10-07
updated: 2026-12-04
---

# 0006 · The Google gate is the auth

## Decision

The app has no login of its own. It sits behind the Pi's existing oauth2-proxy + nginx `auth_request`
gate (the same block as `qbit.`, `proxy.` and `crashlog.`), on its own subdomain. The server refuses
every request (except `/healthz`) that does not come from a trusted network (`TRUSTED_CIDRS`, set to
the nginx network `172.21.0.0/16` on the Pi) and publishes no host port.

## Consequences

- One Google login covers the app and every other tile.
- The gate must be verified by the response BODY: a gated vhost returns the sign-in page with a 200.
- Since 30 Oct 2026 the gate also says who is signed in: nginx passes oauth2-proxy's email as
  `X-Forwarded-Email`, which the app trusts for the same reason it trusts the network (ADR 0019).
- Since 29 Nov 2026 the client sends API and resume fetches with `redirect: 'manual'` and treats
  `401`, opaque/3xx redirects, and `200 text/html` responses (the oauth2-proxy sign-in page) as an
  expired session (`AuthExpiredError`), showing `🔒 Sign-in expired` on the sync pill instead of
  `📡 Server unreachable`; clicking the pill reloads the page so the gate signs the user back in on
  the same URL.
- Since 4 Dec 2026 every uploaded file is served with `X-Content-Type-Options: nosniff` and
  `Content-Security-Policy: sandbox` (whole, ranged and 416 alike). Files are same-origin behind the gate and `.mscx` and
  `.musicxml` go out as `+xml` types, so a crafted XHTML upload opened directly could otherwise run script as the
  signed-in user. The app only ever fetches these bytes (pdf.js, the loaders, `<audio>`) or downloads them
  (`download` on the piece's file link); none is shown as a page, so nothing needs scripts from them. Opening a PDF
  straight in a tab no longer shows it in the browser's viewer (a sandboxed PDF is not displayed inline); download it.
