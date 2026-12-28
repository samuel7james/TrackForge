# Security Policy

## Reporting a vulnerability

Please report security issues privately rather than opening a public issue.
Use GitHub's **Report a vulnerability** button under this repository's
**Security** tab (Private Vulnerability Reporting), which opens a private
advisory visible only to the maintainer.

Include enough to reproduce: the affected URL or endpoint, the request, and
what you observed. A realistic proof-of-concept helps; please don't run
denial-of-service or data-destruction tests against the live site.

You can expect an acknowledgement within a few days.

## Scope

TrackForge is a solo project with no user accounts. Identity is intentionally
lightweight:

- `viewerId` / `authorId` are per-browser cookies, not secrets. They identify
  a browser, not a person, and grant no authority on their own.
- A track's `editToken` is a bearer secret, held only in the creating
  browser's `localStorage`.
- A single operator (`/admin`) authenticates with credentials from
  environment variables.

Reports that amount to "clearing cookies resets per-browser state" or
"anyone can inflate a play count" describe accepted trade-offs of the
no-accounts design, not vulnerabilities.

## Operational notes

- **Admin configuration must not use the placeholders** in `.env.example`.
  The app refuses to authenticate or sign sessions when `ADMIN_USERNAME` /
  `ADMIN_PASSWORD` are `change-me` or `ADMIN_SESSION_SECRET` is the
  placeholder or shorter than 32 characters.
- **Revoking admin sessions:** admin sessions are stateless signed cookies,
  so logout only clears the cookie in the current browser. To invalidate
  every outstanding session at once (e.g. a cookie may have been copied),
  bump `ADMIN_SESSION_EPOCH` (default `1`) or rotate `ADMIN_SESSION_SECRET`
  in the deployment environment.

## Known follow-ups

- **Full Content-Security-Policy.** Only `frame-ancestors`, `object-src`,
  `base-uri` and `form-action` are enforced today. A nonce-based
  `script-src`/`style-src` policy needs to be built in middleware and tested
  against Next's inline bootstrap and the WebGL / worker / audio pipeline
  before it can be enforced without risking a blank page; it should be
  rolled out `Report-Only` first.
- **Prisma 8 upgrade.** The `prisma` CLI dependency chain carries advisories
  fixable only by a major upgrade. It runs at build time (`prisma migrate
  deploy` / `generate`) on the local schema, not on the request path, so it
  is tracked as a separate upgrade rather than forced into a patch.
- **Creator attribution.** Because there are no accounts, anyone can set
  their `authorId` cookie to a public creator id and publish tracks that
  then appear on that creator's page. Closing this requires a signed creator
  handle or real accounts — a design decision, not a patch.
