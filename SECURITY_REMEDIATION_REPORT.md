# KNOWME Studio Security Remediation — Phase 1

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

## Remaining Risks

- Render's actual start command is not stored in this repository. Production Flask CLI startup is rejected, the direct entry point disables debug components, and the app blocks direct debug-property activation. Check the external Render service configuration to confirm it uses an intended production WSGI server and does not wrap the app in external debug middleware.
- Render ingress/body-size behavior was not inspected. The app-level limit is in place; configure an edge limit too if the service exposes one.
- `SESSION_COOKIE_SECURE` requires HTTPS for browser sessions to work. Confirm Render terminates HTTPS and redirects HTTP as intended.
- No production deployment, live database, or external integration was tested. The fixes are verified by source inspection and local regression tests only.
