# ADR 0006 · One configured public origin

Status: accepted 2026-12-27. Refines [ADR 0002](0002-siwe-auth.md). Its nonce, signature, session and
cookie rules are unchanged.

## Context

Sign-in compared the signed address with the server's own request URL. Behind an HTTPS proxy Next.js
reports that as `localhost`, so every valid hosted sign-in was refused. Two redirects had the same
fault. Same-origin checks compared `Origin` with `Host`, which a proxy or non-browser client sets.

## Decision

- `APP_ORIGIN` is required in every environment. It is the only source for SIWE domain, URI and
  scheme checks, same-origin (CSRF) checks, and absolute redirects.
- It must be exactly what the browser shows: lowercase scheme and host, plus any non-default port.
  Nothing is repaired or guessed.
- HTTPS is required unless the host is `localhost` or `127.0.0.1`. This holds in every mode, so a
  local production build still works.
- A missing or invalid value stops the server at startup. The log names the setting, not its value.
- `Host`, `Forwarded` and `X-Forwarded-*` never decide the origin.
- A mismatched message is refused before its nonce is consumed or its signature is checked.

- The page to open after sign-in is decided on the server against this origin (`signInDestination`). It
  is parsed as a browser would, since `/\host` and `/<tab>/host` leave the site. Anything outside the
  origin, `/login` and `/api` become Home. Pages never read `next` themselves.

## Consequences

- One deployment has one address. A second domain must redirect to it, and changing it needs a
  restart. Preview deployments need their own value.
- `localhost` and `127.0.0.1` both work, but they are different origins: whichever one `APP_ORIGIN`
  names is the only one accepted. Local commands default to `localhost`.
- Next.js turns `127.0.0.1` into `localhost` in middleware redirects. With `127.0.0.1` configured, each
  page's own guard redirects signed-out visitors instead, without remembering the page they wanted.
- Next.js also compares `Origin` with `Host` or `X-Forwarded-Host` for Server Actions. That check
  stays as an extra layer, so the proxy must pass the public host in one of them. If it doesn't,
  Server Actions are refused.
- Session and access-request cookies were already always `Secure`, `HttpOnly` and `SameSite=Lax`.
  Only development sign-in omits `Secure`, and it returns 404 in a production build.
- Rate limits have their own rule for forwarding headers: [ADR 0007](0007-prelaunch-operations.md).
