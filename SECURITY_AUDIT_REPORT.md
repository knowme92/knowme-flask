# KNOWME Studio Security Audit Report

**Assessment date:** 2026-11-23
**Repository:** `knowme-flask`
**Scope:** Local working tree, 56 Git-tracked files, plus status-only inspection of ignored local files.
**Assessment type:** Read-only source review with safe, isolated local tests.

No application source, templates, styles, JavaScript, migrations, database records, or credentials were changed. This report is the only new project file. The local `.env` exists, is ignored and untracked, and was not opened or used by the tests. No deployed website or production database was contacted.

## A. Executive Summary

KNOWME Studio has a solid set of application controls: global Flask-WTF CSRF protection, server-side Turnstile verification, per-route rate limits on submissions and AI calls, signed admin sessions, password-hash verification, restrictive response headers, SQLAlchemy queries, and application-owned AI quotas. AI request bodies and token use are bounded. The contact and project forms validate values before database writes, and user content displayed in the admin area remains subject to Jinja autoescaping.

One **confirmed MEDIUM** application-layer vulnerability was found: the public URL-encoded form endpoints have no request-body size limit. A single harmless 600,000-byte local request was parsed and reached normal form validation, returning `400` rather than `413`. The AI endpoint has a separate explicit byte limit. Whether Render applies an upstream cap was not verifiable from this repository.

Three additional findings are **POTENTIAL**, because exploitability depends on deployment settings or abuse conditions that were not inspected: a development entry point enables Flask debug mode if run directly; session cookies default to no `Secure` attribute unless configured; and public submissions can accumulate indefinitely while the admin page fetches every contact message.

| Status | Severity | Count |
|---|---:|---:|
| Confirmed vulnerabilities | Medium: 1 | 1 |
| Potential vulnerabilities | High: 1; Medium: 2 | 3 |
| Confirmed Critical or High | 0 | 0 |
| Potential Critical or High | High: 1 | 1 |

No critical finding was confirmed. The overall source-level assessment is **moderate risk pending production configuration verification and remediation of the request-size issue**. Dependency vulnerability coverage is incomplete because `pip-audit` was unavailable and package installation was not authorized.

## B. Project Attack Surface

| Component | Routes or files | Trust boundary / security relevance |
|---|---|---|
| Public pages | `/`, `/home`, `/prices`, `/projects`, `/why-knowme`, `/robots.txt`, `/sitemap.xml` | Rendered through Flask/Jinja; metadata includes request-derived absolute URLs in the shared base template. |
| Contact form | `POST /contact` | Public name, email, and message are validated, then stored in `ContactMessage`; CSRF, Turnstile, and a per-IP limiter apply. |
| Project form | `POST /start-project` | Public project and contact data are validated against length limits and allowlists, then stored in `ProjectRequest`; CSRF, Turnstile, a honeypot, and a per-IP limiter apply. A reference URL is stored for display and is not fetched by the server. |
| Admin | `/admin/login`, `/admin`, `/admin/logout`, `/admin/messages/<id>/toggle-read`, `/admin/messages/<id>/delete` | One environment-configured admin identity; cookie session; login and mutations are limited; mutations use POST and global CSRF validation. |
| AI chat | `POST /api/chat` | Browser input passes through CSRF, Turnstile, Flask-Limiter, byte/character/token limits and database-backed quota reservations before a fixed outbound OpenRouter request. |
| External integrations | Cloudflare Turnstile; OpenRouter | Both outbound destinations are fixed in source. Secrets are read from environment variables. No user-supplied URL is fetched. |
| Database | SQLAlchemy models and `migrations/*.sql` | Public forms create records; AI quotas store pseudonymous identity hashes and request/token metadata, not conversation text. ORM statements bind values. Migrations contain static SQL and are documented as manually applied. |
| Browser assets | `static/*.js`, `static/js/**`, CSS, templates | Chat text uses DOM text nodes; no user-controlled HTML rendering was found. Vendored Three.js-related scripts were pattern-scanned for common executable HTML sinks. |

The repository contains no tracked `render.yaml`, `Procfile`, Dockerfile, Python project manifest, or dependency lockfile. The Render start command, production environment values, ingress request limits, and proxy behavior therefore could not be verified.

## C. Critical Vulnerabilities

None confirmed or potential from the evidence available.

## D. High-Severity Vulnerabilities

### KMS-02 — Debug mode is enabled by the direct-run entry point

**Status:** POTENTIAL VULNERABILITY — conditional on the production start command.
**Severity:** HIGH if the deployed service runs `python app.py`; otherwise not applicable.
**CWE:** CWE-489, Active Debug Code.

`app.py:1663-1667` calls `app.run(debug=True)` when the module is run directly. The repository does not include Render startup configuration, so it is unknown whether production imports the app through Gunicorn (which would skip this block) or invokes the script directly. Flask documents that the built-in debugger can execute Python from a browser and must not be enabled in production ([Flask debugging guidance](https://flask.palletsprojects.com/en/stable/debugging/#in-production)).

No debugger was started and no debugger endpoint was probed. Confirm the Render start command does not execute this branch; make the production entry point explicitly non-debug regardless of environment.

## E. Medium-Severity Vulnerabilities

### KMS-01 — Public URL-encoded forms have no request-body cap

**Status:** CONFIRMED at the Flask/Werkzeug application boundary; production reachability may be mitigated by an upstream limit that was not inspected.
**Severity:** MEDIUM.
**CWE:** CWE-400, Uncontrolled Resource Consumption.

Evidence: `app.py:84-140` configures the application but does not set `MAX_CONTENT_LENGTH`; `app.py:430-445` and `app.py:660-696` access `request.form` and then validate individual fields. Global CSRF protection is initialized at `app.py:301`, and Turnstile checks occur in the view after form data is accessed. The `/api/chat` route separately sets a byte limit at `app.py:1389-1395`; the public HTML forms do not. Requirements pin Werkzeug 3.1.9. Its release notes state that URL-encoded form data is limited by `max_content_length`, not `max_form_memory_size` ([Werkzeug 3.1.9 changes](https://github.com/pallets/werkzeug/blob/3.1.9/CHANGES.rst)); Flask documents that `MAX_CONTENT_LENGTH` is unset by default ([Flask resource-use guidance](https://flask.palletsprojects.com/en/stable/web-security/#resource-use)).

**Exploit conditions:** An attacker can reach the Flask app with a URL-encoded request larger than normal form limits and the hosting edge does not reject it first. A public CSRF token is obtainable from a normal page. The body is parsed before per-field validation and before the view's Turnstile decision. Per-IP rate limits reduce repeated attempts but do not bound the size of one request.

**Impact:** A large body can consume memory and parsing time in a worker before the route rejects missing or invalid fields. This can reduce service availability. The source does not prove that Render permits such a request; the hosting edge was not tested.

**Harmless local proof:** In an isolated test process using an in-memory SQLite URL, synthetic environment values, no provider calls, and no successful form data, one 600,000-byte `application/x-www-form-urlencoded` submission with a valid local CSRF token to `/start-project` returned the application's normal `400` validation response rather than `413`. No database write occurred. This demonstrates that the app accepted and parsed a body larger than 500 KB; no larger request or load test was attempted.

**Remediation:** Set an application-wide `MAX_CONTENT_LENGTH` suitable for these forms and a matching ingress/WSGI body cap. Keep the AI-specific limit as a tighter endpoint limit. `MAX_FORM_MEMORY_SIZE` alone is not the cap for URL-encoded bodies on the pinned Werkzeug version.

**Regression test:** With a valid CSRF token, submit a URL-encoded body over the configured maximum to both `/contact` and `/start-project`; assert `413` and assert neither form writes a row.

### KMS-03 — Session cookies can be issued without `Secure`

**Status:** POTENTIAL VULNERABILITY — production environment and HTTP-to-HTTPS edge behavior were not inspected.
**Severity:** MEDIUM if production serves an HTTP path without an edge redirect.
**CWE:** CWE-614, Sensitive Cookie in HTTPS Session Without 'Secure' Attribute.

`app.py:284-293` sets `SESSION_COOKIE_SECURE` from an environment variable and defaults it to `false`. Production startup does not require this setting to be true. `HttpOnly`, `SameSite=Lax`, and a 30-minute permanent-session lifetime are configured, but they do not replace the `Secure` attribute. Flask documents that the default for `SESSION_COOKIE_SECURE` is `False` and that browsers only restrict the cookie to HTTPS when it is enabled ([Flask cookie configuration](https://flask.palletsprojects.com/en/stable/config/#SESSION_COOKIE_SECURE)).

**Exploit conditions and impact:** The production setting is absent/false and a client can reach the app over HTTP without an upstream HTTPS redirect. A network attacker could then attempt to capture an admin session cookie. Render's edge behavior and the actual environment setting were not checked, so this is not a confirmed deployed vulnerability.

**Safe proof:** The source-level default evaluates to false when `SESSION_COOKIE_SECURE` is unset. No production login or cookie was exercised.

**Remediation:** Force `SESSION_COOKIE_SECURE=True` in production or fail startup when it is false; verify the platform's HTTP redirect separately.

**Regression test:** Under a production-like test configuration, assert the admin `Set-Cookie` header includes `Secure`, `HttpOnly`, and `SameSite=Lax`.

### KMS-04 — Public submissions can grow without retention; admin loads every contact row

**Status:** POTENTIAL VULNERABILITY — abuse feasibility depends on valid Turnstile tokens, distributed sources, database capacity, and hosting controls.
**Severity:** MEDIUM.
**CWE:** CWE-400, Uncontrolled Resource Consumption.

Contact submissions are inserted at `app.py:565-577`; project requests are inserted at `app.py:897-900`. Both endpoints have per-IP limits and Turnstile checks, but there is no global submission cap or retention policy in the application. The admin route selects all contact rows and calls `.all()` without pagination at `app.py:1013-1029`. Project requests are read with a 100-row limit at `app.py:1032-1048`, but the stored requests still have no application retention path. Contact messages can also be deleted individually by an authenticated admin (`app.py:1126-1147`).

**Exploit conditions:** An attacker must submit accepted requests with valid CSRF and Turnstile tokens. Distributed sources or a valid-token supplier could evade the per-IP ceiling over time. No stress or mass-submission test was run.

**Impact:** Accumulating contact and project rows consume database storage. Loading every contact on each admin visit causes query time, response size, and worker memory to grow with the table.

**Safe proof:** The insert path has no global count/retention check, and the dashboard query has no limit. This was established by source review; no rows were added for this audit.

**Remediation:** Paginate contact messages, define retention/archival for contact and project data, and consider a global submission budget or abuse monitoring in addition to per-IP limits and Turnstile.

**Regression test:** Seed synthetic records in a temporary database, assert the admin response only loads the requested page, and test that the documented retention operation removes only expired synthetic records.

## F. Low-Severity Issues and False Positives

No confirmed Low-severity vulnerability was identified.

- **DOM XSS sink reviewed, not exploitable:** `static/js/homepage_motion.js:166-170` uses `innerHTML` only when a translated value contains known `<br>` or `<em>` markup. Values come from bundled, static UI translation constants, not form input or AI output. Chat messages and provider replies use `textContent` (`static/script.js:2337-2349`).
- **Jinja escaping bypass not found:** No `|safe`, `autoescape false`, or `Markup(...)` use was found in templates. Admin-rendered names, emails, messages, descriptions, and reference URLs remain autoescaped.
- **Reference URL is not SSRF:** `app.py:851-865` checks the submitted reference URL is HTTP(S), and `app.py:870-895` stores it. No server fetch follows it. The admin template renders it as a link with `rel="noopener noreferrer"`.
- **SQL `text()` matches are not SQL injection:** `check_database.py` uses constant diagnostic SQL; migration SQL is static; application reads/writes use SQLAlchemy ORM expressions. No user-controlled SQL fragment was found.
- **No file upload or user-directed filesystem path:** No upload route or user-controlled `open`, `send_file`, or file-serving path was identified.
- **Potential Host-derived metadata is low impact:** `templates/base.html` uses the request host in `og:url` and external asset URL generation. Jinja escapes these attributes, and no authentication link or executable context depends on them. No material exploit was established; host allowlisting can be considered if external proxy host validation is not guaranteed.

## G. Security Configuration Review

- **CSRF:** `CSRFProtect(app)` is enabled globally at `app.py:301`. No CSRF exemptions were found. Login, contact, project, and admin forms include tokens. The chat client sends `X-CSRFToken` (`static/script.js:2487-2500`). Logout, toggle-read, and delete are POST routes. No state-changing GET route was found.
- **Authentication and sessions:** Admin login compares a configured username and uses `check_password_hash` (`app.py:943-987`). It clears prior session data before setting the admin flag, marks the session permanent, and uses a 30-minute lifetime. Login is rate limited. No registration, password-reset, or user-ID-based access path exists. Password-hash strength and production secret entropy were not inspected.
- **Rate limits and abuse controls:** Contact: 5/minute and 30/hour; project: 5/minute and 20/hour; admin login: 5/minute and 20/hour; chat: 10/minute. Production refuses to start without a shared Flask-Limiter storage URI and an explicit `AI_TRUSTED_PROXY_COUNT` (`app.py:94-123`). Actual production values were not verified.
- **Turnstile:** Production startup requires both keys. Server-side Siteverify validates success, expected action, and allowed hostname (`app.py:177-271`). Siteverify network errors fail closed. Local development disables it when keys are absent. Turnstile token replay/expiry behavior is delegated to Cloudflare Siteverify; no live integration test was run.
- **AI security:** The OpenRouter key is read from an environment variable and sent only to a fixed URL. User messages are role/type/length validated; the browser cannot submit a `system` role. Input bytes, message count, per-message and total characters, token budget, output tokens, concurrency, per-visitor/IP/global quotas, and provider timeout are bounded. Usage metadata uses HMAC identity hashes; chat contents are not stored by the quota tables. Prompt injection can influence generated text, but the app exposes no tools or privileged action for the model to invoke. Conversations are sent to OpenRouter; users are warned not to share secrets.
- **SQL and migrations:** SQLAlchemy statements bind input values. Migration scripts contain static DDL and are not executed at startup. The database engine disables SQL echo and hides bound parameters (`database.py:15-19`). No live PostgreSQL connection was attempted.
- **Security headers:** `app.py:1196-1303` adds CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and a restrictive `Permissions-Policy`. CSP allows local assets and Cloudflare Turnstile, disallows objects, and sets `frame-ancestors 'none'`. HSTS is set for secure/forwarded-HTTPS requests with a one-year max age and `includeSubDomains`. The application does not itself redirect HTTP to HTTPS; edge behavior is unknown. No CORS extension or permissive CORS headers were found (same-origin browser policy remains the default).
- **Secrets and configuration:** `SECRET_KEY`, database URL, admin password hash, Turnstile credentials, and OpenRouter key are environment-driven. Required values are checked for presence, but secret strength is not validated. `AI_QUOTA_HMAC_SECRET` falls back to `SECRET_KEY`; `AI_QUOTA.md` recommends a separate stable secret. `.env` is ignored and untracked; no `.env` path appeared in visible Git history. A high-confidence pattern scan of tracked source and Git history found no secret signatures. Gitleaks/TruffleHog were unavailable, so this is not a guarantee against all secret formats or history leaks. `check_database.py` was not run because it connects using the configured database URL.
- **Debug mode:** The direct-run debug block is described in KMS-02. Production startup command is absent from the repository.

## H. Dependency Assessment

`requirements.txt` pins 23 packages, including Flask 3.1.3, Werkzeug 3.1.9, Jinja2 3.1.6, SQLAlchemy 2.0.52, Flask-WTF 1.3.0, Flask-Limiter 4.1.1, and Gunicorn 26.2.0. `pip check` reported no broken requirements. No `pyproject.toml` or lockfile is tracked.

`pip-audit`, Bandit, Ruff, Pytest, Gitleaks, TruffleHog, and Semgrep were not available in PATH or the configured project venv. No packages were installed. Therefore **a complete CVE/advisory scan was not performed**. Upstream release notes were spot-checked: Flask 3.1.3 includes its session-access fix ([Flask changes](https://github.com/pallets/flask/blob/3.1.3/CHANGES.rst)); Werkzeug 3.1.9 includes recent Windows `safe_join` fixes ([Werkzeug changes](https://github.com/pallets/werkzeug/blob/3.1.9/CHANGES.rst)). The application has no user-controlled file-serving route, so those path fixes do not establish a project-level path traversal issue. This spot check is not a substitute for `pip-audit`.

**Assessment:** No dependency vulnerability was confirmed, but dependency security remains **NOT TESTABLE / incomplete** as a full advisory assessment. Exact pins and a passing `pip check` establish dependency consistency, not absence of CVEs.

## I. Exploitability Analysis

The detailed conditions, evidence, impacts, local proof status, remediations, and regression tests for all four findings are recorded under KMS-01 through KMS-04 in sections D and E. Summary:

| ID | Affected component / route | Classification | Safe proof status |
|---|---|---|---|
| KMS-01 | `POST /contact`, `POST /start-project` | Confirmed app-layer request-size weakness; medium; CWE-400 | One 600 KB isolated local test reached normal validation and returned 400; no database write. |
| KMS-02 | Direct `app.py` startup | Potential, conditional high; CWE-489 | Not launched; deployment command is unavailable. |
| KMS-03 | Flask session cookie configuration | Potential, conditional medium; CWE-614 | Source default reviewed; no production cookie inspected. |
| KMS-04 | Public form inserts and `/admin` contact query | Potential medium; CWE-400 | Source flow reviewed; no mass submissions or synthetic database rows created. |

## J. Recommended Remediation Plan

### Immediate

1. Add a global request-body cap and verify matching Render/WSGI ingress limits. Regression-test both public form routes with an oversized URL-encoded body.
2. Verify Render starts the app through Gunicorn or another production WSGI server. Remove or guard the direct-run debug configuration so production cannot enable the interactive debugger.
3. Require secure session cookies in production and verify HTTP requests are redirected to HTTPS at the hosting edge.

### Short term

4. Paginate the admin contact-message query and define retention/archival controls for contact messages, project requests, and AI quota metadata.
5. Run `pip-audit` against the pinned requirements in a controlled environment and add a repeatable dependency advisory scan. Add a secret scanner for repository history.

### Ongoing verification

6. Validate the configured trusted proxy count, shared rate-limit backend, Turnstile host allowlist, secure-cookie setting, and production start command from Render configuration without exposing credential values.
7. Add route-level security regression tests for CSRF rejection, Turnstile failure, oversized form rejection, admin authorization, response headers, and paginated admin queries.

## K. Tests and Tools Executed

- **Existing tests:** `python -m unittest discover -s tests -v` using the configured Python 3.15 venv — **41 tests passed**. The suite uses temporary SQLite databases and a mocked OpenRouter response; it does not use the real database or provider key.
- **Dependency consistency:** `python -m pip check` — **No broken requirements found.**
- **Safe dynamic request-size check:** One 600,000-byte URL-encoded request against local `/start-project` with in-memory SQLite and synthetic test configuration — **returned 400 after parsing, not 413**. No row was written; no provider call or external request occurred.
- **Static review:** All 56 tracked paths inventoried; Python route/config/query patterns, templates, app-owned JavaScript DOM sinks, CSS import/executable URL patterns, migration SQL, `.gitignore`, and Git history secret signatures reviewed. No secret values were printed or transmitted.
- **Availability checks:** Bandit, `pip-audit`, Ruff, Pytest, Gitleaks, TruffleHog, and Semgrep were checked and unavailable. None were installed.

No traffic flood, stress test, production request, live Turnstile validation, real OpenRouter call, real PostgreSQL operation, or destructive test was performed. `check_database.py` and migration scripts were not run.

## L. Remaining Risks and Limits

- Render's body-size limit, HTTPS redirect, start command, environment values, proxy count, and shared rate-limit store were not available in the repository and were not inspected remotely.
- No live test was made against Turnstile, OpenRouter, PostgreSQL, or the deployed website.
- The 600 KB request test establishes that the local app parses a body beyond 500 KB; it does not test larger bodies or demonstrate service exhaustion.
- Dependency advisory coverage is incomplete because `pip-audit` was unavailable. The manual upstream spot check was limited.
- The `.env` file was not read, and no secret values were exposed. The heuristic Git-history scan is not equivalent to a dedicated secret scanner.
- The AI provider receives submitted conversation text. The repository does not establish provider-side retention or processing terms.
- The assessment is a source and isolated-test review, not a penetration test of Render or a guarantee that infrastructure controls are configured as intended.
