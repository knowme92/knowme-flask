# KNOWME Studio Security Remediation — Phase 1

## Current engagement addendum - 2026-12-11

This addendum supersedes the historical "awaiting approval" test status in the Phase 2 section below. Prior report history is retained.

### Summary

Four current issues were remediated: the Pillow version range that admitted CVE-2026-96643; same-origin script execution from directly opened Agent draft previews; active internal Agent tasks continuing after a grant was revoked; and missing disclosure that prompts go through OpenRouter to the selected model provider. Test database creation now fails closed unless the test uses SQLite memory or a file under the OS temporary directory. Existing KMS-01 through KMS-04 remediations in the worktree were also regression-tested.

No production host, database, email service, AI provider, or cloud account was accessed. `.env` was not opened. No credential rotation, external configuration change, deployment, commit, or push was performed. `.git` is read-only, so the requested branch could not be created; the checkout remains on `main`.

### Files changed for this engagement

- `app.py` - sandbox CSP for Agent previews and live permission checks during internal Agent execution.
- `integrations/routes.py` - cancellation and approval-context cleanup on project revocation and profile changes.
- `requirements.txt` - Pillow minimum raised to 13.0.0.
- `database.py` and `knowme_mcp/config.py` - disable dotenv loading for tests; enforce isolated SQLite test databases.
- `templates/base.html`, `templates/home.html`, `static/script.js`, `static/js/start_project_3d.js` - provider-recipient disclosures in English, Russian, and Armenian.
- `integrations/tests/test_security.py` - scope reduction, task cancellation, context deletion, preview CSP, and disclosure regression tests.
- `integrations/tests/test_migrate.py` - reject non-SQLite and out-of-temp test database targets.
- `tests/test_ai_quota.py` - isolate rate limiter state and correct pagination navigation assertions.
- `SECURITY_AUDIT_REPORT.md` and this file - current findings and verification.

Other uncommitted modifications, deleted MCP support files, and untracked files present before this engagement were preserved. `.baby/`, `PATCH_MANIFEST.json`, and `UPDATE-MANIFEST.json` remain untouched. No BABY AI Phase 2 tests were read or run.

### Finding status

| Finding / control | Status | Verification |
|---|---|---|
| Pillow dependency range admitted CVE-2026-96643 | **Fixed; production runtime not fully verified.** Manifest floor is 13.0.0. | Local Pillow is 13.0.0; `pip check` passed. No vulnerable-version payload was run. |
| Agent preview JavaScript could run in the KNOWME origin when directly opened | **Fixed and verified.** CSP sandbox excludes `allow-same-origin`. | Synthetic preview test checks response policy and benign script content. |
| Active internal task continued after grant revocation | **Fixed and locally verified.** Runtime rechecks live permissions; revocation cancels tasks and clears pending approval JSON. | Synthetic scope-reduction and project-revocation tests pass. No provider request was held open during the test. |
| Missing prompt recipient disclosure | **Fixed; browser rendering not independently checked.** | Source/localization regression test checks both chat templates and all three locale dictionaries. |
| KMS-01 request body size | **Fixed and verified in existing worktree.** Global cap is 12 MiB with tighter AI caps and static 413 responses. | Synthetic oversized form and AI tests pass. |
| KMS-02 production debug behavior | **Source fix verified; deployment marker/start command unverified.** | Tests cover debug guards, CLI refusal, and server flags. Verify `RENDER=true` or `APP_ENV=production` in the live service. |
| KMS-03 production Secure cookie | **Source fix verified; HTTPS edge unverified.** | Production-like login test checks `Secure`, `HttpOnly`, and `SameSite=Lax`. |
| KMS-04 admin contact pagination | **Fixed and verified.** Contact messages are paginated at 50 per page. | Synthetic 0-101 record boundary, ordering, invalid-page, total count, and navigation tests pass. |
| Test-to-production DB isolation | **Fixed and verified.** Tests reject non-SQLite and out-of-temp SQLite targets. | Negative URL checks and full test run pass. |

### Regression results

Configured PyCharm Python 3.15 environment:

```text
python -m unittest tests.test_ai_quota integrations.tests.test_email_service integrations.tests.test_migrate integrations.tests.test_oauth_cimd integrations.tests.test_security integrations.tests.test_sketchfab_import_safety integrations.tests.test_website_validator
Ran 108 tests in 15.694s
OK (skipped=1)
```

The skipped test is `MCPGatewayEndToEndTests`, which requires the separate KNOWME MCP service environment. `pip check` reported no broken requirements. `git diff --check` found no whitespace errors; Git emitted only line-ending normalization warnings.

The MCP service cannot start from this worktree because existing uncommitted deletions remove `knowme_mcp/context.py`, `knowme_mcp/services/knowme_api.py`, package initializers, and `knowme_mcp/requirements.txt`, while remaining files import those modules. These deletions were preserved. Restore or deliberately replace those files before deploying this checkout.

### Production and external follow-up

No credential rotation is indicated by source evidence. No rotation was performed. If separate evidence shows a secret was exposed, rotate it through the approved provider workflow before deployment.

Before deployment, an operator should:

1. Restore or deliberately replace the missing MCP support files and dependency manifest, then run the MCP suite in its service environment.
2. Verify the production WSGI start command and set `RENDER=true` or `APP_ENV=production`.
3. Set `AI_TRUSTED_PROXY_COUNT` to the verified ingress proxy count and configure a shared `RATELIMIT_STORAGE_URI`.
4. Verify HTTPS/TLS and HSTS at the edge, Turnstile keys/hostnames, and production database TLS, least-privilege access, and backups.
5. Verify strong independent `SECRET_KEY`, `AGENT_TOKEN_PEPPER`, internal API secret, OpenRouter, Cloudflare, and SMTP credentials. Keep them out of Git and browser code.
6. Set retention/deletion for contact/project rows, quota metadata, backups, and pending Agent approval context. Its 15-minute expiry is currently checked lazily when a job is revisited, so abandoned context may remain until cleanup.
7. Run an advisory scanner against both dependency environments and introduce a lockfile/update process.

The production runtime, database, DNS, backups, Cloudflare, SMTP, and external MCP service were not inspected. No production operation was performed.

**Date:** 2026-11-24
**Scope:** The three approved remediations from `SECURITY_AUDIT_REPORT.md` only.

## Files Modified

- `app.py` — production debug guard, global request limit and controlled 413 response, and environment-sensitive session cookie settings.
- `tests/test_ai_quota.py` — seven regression tests using synthetic values and isolated SQLite.
- `SECURITY_REMEDIATION_REPORT.md` — this report.

No `.env` file or secret value was read. No database schema, migration, existing data, AI provider routing, credentials, or frontend design was changed. No commit or push was made.

## Exact Fixes

### 1. Production debug mode

- Added `ProductionSafeFlask`, which rejects attempts to set `app.debug = True` when the application is in production. Flask's CLI sets the app's debug property; the guard makes a debug-enabled production CLI configuration fail closed during startup.
- Added a production startup guard that rejects Flask CLI execution whenever `FLASK_RUN_FROM_CLI=true`. This prevents Flask CLI `--reload` or `--debugger` options from bypassing the app's direct-startup settings.
- Set the application `DEBUG` configuration to `False` at creation.
- The direct `python app.py` entry point now passes `debug=False`, `use_debugger=False`, and `use_reloader=False` in production. Local direct development keeps its existing debug, debugger, and reloader behavior.
- The repository has no tracked `render.yaml`, `Procfile`, Dockerfile, or other Render start-command configuration. Gunicorn is listed in `requirements.txt`, but I did not assume that Render uses it. The Render dashboard command was not available in the local project, so it still needs an operational check.

### 2. Global request-body limit

- Added `MAX_CONTENT_LENGTH = 1_048_576` bytes (1 MiB). The limit is documented in `app.py`; the contact and project form fields are much smaller, so this allows generous URL-encoding overhead while bounding what Flask parses.
- Added a `RequestEntityTooLarge` handler. Public form requests receive a static plain-text `413 Request body too large.` response; AI requests receive a static JSON error. The handler does not log or echo submitted data.
- The AI endpoint retains its tighter endpoint-specific byte limit. Existing AI endpoint behavior, provider routing, and credentials were not changed.

**Render ingress:** The Flask cap enforces the limit after a request reaches the WSGI application. An additional edge/request-size cap is recommended as defense in depth so oversized bodies can be rejected earlier. The repository contains no Render ingress configuration, and I did not inspect the Render dashboard or assume a platform default. Verify the current service's available request-size controls and align them with the 1 MiB app limit.

### 3. Session cookie hardening

- `SESSION_COOKIE_SECURE` is now always `True` when `RENDER=true` or `APP_ENV=production`, even if the environment setting explicitly says `false`.
- In development, the existing `SESSION_COOKIE_SECURE` environment override remains available and defaults to `False` for local HTTP use.
- `SESSION_COOKIE_HTTPONLY=True` and `SESSION_COOKIE_SAMESITE="Lax"` are retained in both environments. The 30-minute permanent session lifetime is unchanged.

## Tests Executed

Command: `python -m unittest discover -s tests -q` using the configured Python 3.15 project environment, with bytecode writing disabled.

- Existing suite: **41 passed**.
- New regression tests: **7 passed**.
- Total: **48 passed, 0 failed, 0 skipped**.

The seven new tests verify:

1. Production debug assignment and production Flask CLI startup are rejected; production server flags disable debug, debugger, and reloader.
2. Development debug mode and local server flags remain available.
3. Production and development cookie settings, including development opt-in for `Secure`.
4. A production-configured login emits `Secure`, `HttpOnly`, and `SameSite=Lax`, and the admin session still works.
5. A normal contact form still saves under the global body cap.
6. A normal Start Project form still saves under the global body cap.
7. Harmless oversized URL-encoded posts to both public forms return the static 413 response, do not echo the payload, do not invoke the exception logger, and do not write rows.

The new form tests use an in-memory SQLite database and synthetic test data. Oversized payloads are just over 1 MiB and are sent one at a time to the local Flask test client. Existing AI tests also passed, including CSRF, quotas, mocked provider behavior, and AI-specific 413 handling. No test called Cloudflare, OpenRouter, PostgreSQL, or Render.

## Results and Verification

- The production debug setter guard, Flask CLI startup guard, server options, and production/development cookie configuration were tested directly.
- Production-style admin login continued through CSRF validation, set a secure session cookie, and accessed the protected dashboard.
- Normal contact and project submissions continued to validate and persist in disposable test databases.
- Both public forms rejected over-limit bodies with controlled 413 responses before a database write. The response is static and the exception handler does not log the request content.
- The 1 MiB setting leaves the AI chat's existing lower limit in force; all prior chat and quota tests passed.
- No tests were skipped or failed.

## Phase 2 — KMS-04 Admin Pagination (implemented)

**Date:** 2026-12-10

### Files Modified

- `app.py` — admin dashboard route (`/admin`):
  - Added `func` to the SQLAlchemy imports.
  - The unbounded `ContactMessage` query now loads 50 rows per page via `limit().offset()`.
  - Added a lightweight `count()` query for the total-message stat, so `TOTAL CONTACT MESSAGES` remains the true table total, not the page size.
  - The `page` query parameter is parsed defensively; invalid or out-of-range values clamp into the valid range.
  - The route passes `page`, `page_size`, `total_pages`, and `total_messages` to the template.
- `templates/admin.html` — the total stat now uses `total_messages`; a pagination bar (Prev / page links / Next) renders only when `total_pages > 1`, using `url_for('admin', page=...)` so existing admin routes and CSRF forms are untouched.
- `static/style.css` — added an `ADMIN PAGINATION` section matching the existing admin design language (same border, radius, background, and accent hover as the rest of the dashboard). No existing rule was changed.
- `app.py` (verification round) — the pagination query now orders by `created_at DESC, id DESC`, so rows with identical timestamps cannot be duplicated or skipped across pages.

### Phase 2 Verification Scope (completed — tests not yet executed)

Regression suite added in `tests/test_ai_quota.py` (`AdminContactMessagePaginationTests`) on an isolated in-memory SQLite database with `SessionLocal` patched; production `DATABASE_URL`, `.env` secrets, and network calls are never accessed, and the global `TESTING`/`WTF_CSRF_ENABLED` config is restored after each test:

- Boundary cases: 0, 1, 50, 51, 100, and 101 synthetic `ContactMessage` rows — exact rendered `ContactMessage` IDs are asserted per page (page 1 = 50 rows, page 2 = 50/1, page 3 = 1 for 101 rows), not just row counts.
- Deterministic ordering: 101 rows sharing one identical `created_at`; all three pages fetched and the full descending-ID sequence verified with no duplicates or gaps between pages.
- Invalid inputs: non-numeric page falls back to page 1, negative page clamps to page 1, page beyond `total_pages` clamps to the last page (exact records verified).
- Total counter: `TOTAL CONTACT MESSAGES` re-asserted on every page and stays equal to the full table count.
- Navigation: Prev/Next and numbered page links render correctly on first, middle, and last pages; the bar is absent for a single page.

**Status:** test code written and reviewed; awaiting approval to execute.

### Behavior

- Admin dashboard renders only 50 contact messages per page, so response time and memory no longer grow linearly with the table size.
- Existing rows, routes, admin actions (mark read/unread, delete), and project-request listing (still limited to 100) were not changed.
- This is purely an added query bound, as recommended in the Phase 1 report.

### Tests

`python -m unittest discover -s tests -q` could not be run in this step (terminal command execution was declined by the operator). Source-level verification was done by inspection; the Phase 1 suite (48 tests) must be re-run before deploying. The recommended regression test (seed >100 synthetic rows, assert one page renders and page count is correct) remains to be added.

## Recommended Next Remediation (Phase 3 Candidate)

**Recommendation (addition only; no code changed in this step):** Paginate the admin contact-message query. **Update 2026-12-10: implemented — see "Phase 2" above.**

- Current state: `/admin` loads every `ContactMessage` row with `.all()` and no limit (`app.py`, admin dashboard route), so response time and memory grow with the table size.
- Proposed change: replace the unbounded `.all()` query with paginated loading (e.g. 50 rows per page via `db.paginate` / `limit().offset()`), adding a page selector in the admin template. No existing rows, routes, or admin actions would be removed; this is purely an added query bound.
- Regression test to add afterwards: seed a temporary database with >100 synthetic contact rows and assert the admin response renders only one page of rows and total page count is correct.

## Remaining Risks

- Render's actual start command is not stored in this repository. Production Flask CLI startup is rejected, the direct entry point disables debug components, and the app blocks direct debug-property activation. Check the external Render service configuration to confirm it uses an intended production WSGI server and does not wrap the app in external debug middleware.
- Render ingress/body-size behavior was not inspected. The app-level limit is in place; configure an edge limit too if the service exposes one.
- `SESSION_COOKIE_SECURE` requires HTTPS for browser sessions to work. Confirm Render terminates HTTPS and redirects HTTP as intended.
- No production deployment, live database, or external integration was tested. The fixes are verified by source inspection and local regression tests only.
