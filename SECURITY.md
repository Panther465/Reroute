# Security

## Reporting a problem

Please don't open a public issue for a security problem. Use **Report a vulnerability** on the repository's
Security tab (GitHub's private reporting), with what you found, how to reproduce it, and what it lets someone do.
We reply within a week, fix the problem on `main`, and then deploy the fix to the live server. Only the version on
`main`, the one that's deployed, gets security fixes.

## How Reroute protects accounts and data

- **Passwords** are stored only as salted scrypt hashes (RFC 7914's interactive setting), never as text
  (`backend/app/security.py`).
- **Sign-in** gives a 15-minute access token (a signed JWT, sent in the `Authorization` header) and a refresh
  token:
  - The refresh token is random, stored only as a hash, and kept in an `httpOnly`, `Secure`, `SameSite=Strict`
    cookie.
  - It changes on every use. If an old one is used again, every token of that sign-in is revoked, since it was
    probably stolen.
  - Refreshing and signing out also need a CSRF token: the cookie and the `X-CSRF-Token` header must match.
  - The Android app keeps its refresh token in the Android Keystore instead.
- **Limits** in front of every request (`backend/app/middleware.py`):
  - 60 requests a minute per user, and 10 a minute for sign-in, so passwords can't be guessed quickly.
  - A 64 KB body limit.
  - Idempotency keys, so a retried request can't book or charge twice.
- **HTTPS only.** nginx accepts TLS 1.2 and 1.3 only (`infra/nginx/nginx.conf`) and sends:
  - HSTS for a year.
  - A strict Content Security Policy (scripts only from Reroute itself and Google sign-in).
  - `frame-ancestors 'none'`, against clickjacking.
  - `nosniff`, a referrer policy, and a permissions policy that allows only location and the microphone.
- **Containers.** Both APIs run as unprivileged users, not root. Only nginx is published to the internet; the
  databases are reachable only from the server itself (`127.0.0.1`).
- **Secrets** (database passwords, API keys, `RICO_KEY`) are kept in `.env` files, which git ignores, and in
  GitHub's encrypted secrets for CI. None is in the repository.
- **Your data.** Travellers can download their data or delete their account from the Me screen.
  `docs/data-and-privacy.md` lists what's kept, what's never collected, and which outside services see what.
- **Backups.** The live server's databases are backed up every night to Azure Storage, written with the
  server's managed identity rather than a stored key, and kept for 30 days (`infra/azure/`).

## Automatic checks

| Check | What it looks for | When |
| --- | --- | --- |
| CI (`.github/workflows/ci.yml`) | Lint, unit and API tests with at least 70% coverage, the API contract, Postman, and browser tests with axe accessibility checks | Every push and pull request |
| CodeQL (`.github/workflows/codeql.yml`) | Security bugs in the Python and TypeScript code, such as injection or unsafe redirects | Every push and pull request, and every Monday |
| Security (`.github/workflows/security.yml`) | Known vulnerabilities in the Python packages (pip-audit), the web packages (pnpm audit) and the three Docker images, operating system included (Trivy) | Every push and pull request, and every Monday |
| Dependabot (`.github/dependabot.yml`) | Newer versions of packages, base images and GitHub Actions; a pull request for each | Every Monday, and at once for a security fix |

Third-party actions in these workflows are pinned to a commit, not a tag, so a tag that's moved can't change what
runs. Rico's locked files are not unlocked in CodeQL or the Security workflow, so his code isn't scanned there.

## Accepted advisories

`pnpm audit` would report the advisories below; they're listed in `frontend/package.json`
(`pnpm.auditConfig.ignoreGhsas`) so that a new advisory still fails the check. Each one is in a tool that runs only
on a developer's computer while building the app. None of it is shipped in the website or the Android app, and none
of it ever reads input from users or the internet.

| Advisory | Package | Where it's used | Why it's accepted for now |
| --- | --- | --- | --- |
| GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g (moderate) | glob 11 and 13 | Workbox, which lists the files the app keeps offline at build time, and the Capacitor CLI's `rimraf` | They need an attacker's ignore pattern, root folder or cancel signal; ours are fixed in the build config. The fix is glob 14, which neither Workbox nor the Capacitor CLI accepts yet. |
| GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 (moderate) | minimatch 10 | Under glob 11, in the same two tools | Slow matching or a wrong match from a crafted pattern; the patterns are ours. The fix is minimatch 11, which glob 11 doesn't accept. |
| GHSA-w5hq-g745-h8pq (moderate) | uuid 7 | The `xcode` package, which the Capacitor CLI uses only for iPhone projects | Reroute has no iPhone project, and the bug needs a `buf` argument the CLI never passes. |

Fixed rather than accepted (`pnpm.overrides` in `frontend/package.json`):
- `tar` 8.1.5 replaces 7.5 under the Capacitor CLI, which fixes 22 high-severity advisories. Unpacking Capacitor's two
  Android templates with each version gave identical files.
- `cross-spawn` 7.1, `fast-uri` 3.1.9, `serialize-javascript` 7.1.3 and `terser` 5.51.3 are patch releases of the
  versions the tools asked for.

The image scan skips one finding, listed in `.trivyignore`:
- **CVE-2025-47273 (setuptools 70.3.0):** pip bundles `pkg_resources` from that setuptools release and names it in
  its parts list, which is what Trivy reads. The bug is in setuptools' `package_index`, which pip doesn't include.

The base images get the operating system's newest security fixes when they're built (`apt-get upgrade` or
`apk upgrade` in each Dockerfile).

We look at this list again whenever Capacitor or Workbox releases a new version (Dependabot opens the pull request).
