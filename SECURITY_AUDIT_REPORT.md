# KNOWME Studio Security Audit Report

## Current engagement assessment - 2026-12-11

This section is the current assessment and supersedes the 2026-11-23 snapshot and its then-open KMS-01 through KMS-04 findings below. The older snapshot is retained as history. The assessment used the current local worktree; no production service or database was contacted. `.env` was not opened. No production data, credentials, or external configuration was changed. No commit, push, or deployment was made.

### Executive summary

No Critical vulnerability was confirmed. Four current issues were confirmed in code or dependency policy and remediated in this worktree:

1. `requirements.txt` allowed Pillow versions affected by CVE-2026-96643 while the public Start Project image path calls `ImageOps.exif_transpose`. The range now starts at Pillow 13.0.0. The local interpreter has Pillow 13.0.0; the production runtime version was not observable.
2. Owner-authorized Agent draft JavaScript could execute under the KNOWME origin if the private preview URL was opened directly. The preview response now has a CSP `sandbox allow-scripts` restriction that gives the document an opaque origin. The sandbox regression test passes.
3. Revoking a project grant did not mark active internal Agent jobs canceled or erase waiting approval context. A task could make further model calls after revocation, although each tool operation separately rechecked authorization. Live permission checks and cancellation on project revocation or Agent profile edits are now in place.
4. AI chat and Start Project did not name OpenRouter and the selected model provider as recipients of prompts. Visible notices were added in English, Russian, and Armenian.

The four previously documented KMS issues are closed in the current worktree: a global request body cap and controlled 413 response are present; production debug mode is guarded; production cookies are Secure; and the admin contact list is paginated. Their synthetic regression tests passed.

The combined safe local suite ran **108 tests: 107 passed, 1 skipped**. The skip is the separate MCP-service end-to-end suite, which requires the independently deployed MCP environment. `pip check` passed. The full dependency advisory scanner was unavailable, so the dependency review is not exhaustive.

### Scope and method

The review covered Flask routes and security configuration, SQLAlchemy models and data access, external Agent OAuth/MCP workflows, AI provider routing and quotas, generated draft execution, uploads and asset import, email delivery, templates and client code, dependency manifests, tests, migrations, and the repository's deployment/CI files. Validation used only synthetic accounts/data and test databases. External providers were mocked by the tests. The database module now rejects test connections to non-SQLite databases and rejects SQLite files outside the OS temporary directory.

The initial Git state already contained uncommitted user/Agent edits, deletions, and untracked work. Those were preserved. Creating a dedicated branch failed because `.git` is read-only in this environment; the branch remains `main`. The untracked `.baby/`, `PATCH_MANIFEST.json`, and `UPDATE-MANIFEST.json` were left untouched. No BABY AI Phase 2 tests were read or run.

### Architecture and attack surface map

| Boundary | Entry points and data | Controls observed |
|---|---|---|
| Public website | `GET /`, `/home`, `/prices`, `/projects`, `/why-knowme`, `/robots.txt`, `/sitemap.xml`; `POST /contact` and `/start-project` | Flask-WTF CSRF, server-side Turnstile in production, request and per-route limits, bounded field/file validation, Jinja escaping. |
| Public AI | `POST /api/chat`, `/api/start-project/assistant`, `/api/start-project/generate-image`; public Sketchfab catalog search | Server-side provider keys, fixed provider URLs, model allowlists where selectable, CSRF/Turnstile where applicable, rate limits, input/output caps, quota and concurrency accounting, mocked provider tests. |
| Administrator | `/admin/login`, `/admin`, `/admin/logout`, message state/delete actions, project image/package retrieval | One environment-configured admin identity, password-hash check, login limit, CSRF on mutations, `admin_required`, project/image association checks, no-store dashboard responses. Contact rows are paginated to 50; project requests are limited to 100. |
| Agent identity and OAuth | OAuth metadata, public-client registration, authorize/consent, one-time login and project-claim links, token, revoke, and project permission routes | Authorization Code + PKCE S256, redirect validation, session state, hashed one-time/access/refresh token storage, refresh rotation, live grant checks, scope-limited project grants, browser CSRF protection except protocol/service endpoints. |
| Internal Agent UI/runtime | Profile CRUD, task status/cancel, project workspace and draft preview, activity and approvals | Verified identity + ownership grant, profile project/tool allowlists, bounded tool registry, per-tool scope checks, model quota, write approval for publication, task cancellation and revocation checks. No shell, arbitrary command, or general filesystem tool is exposed. |
| Separate MCP service | `/health`, protected-resource metadata, MCP initialize/tool listing, `/mcp` tool calls | Public health/discovery only; Host/Origin and body validation, bearer token plus private service secret, per-tool scope enforcement, fixed internal API paths, no inherited proxy settings, no redirects, bounded responses. |
| Files and assets | Start Project image references; Sketchfab archive import; project draft/site package | PNG/JPEG/WEBP only, total/file/pixel caps, image re-encoding, private storage and admin/project checks; archive path/size/file-count checks and fixed Sketchfab hosts; drafts validated before storage and publication. |
| Data and services | SQLAlchemy/PostgreSQL configuration, OpenRouter, Cloudflare Turnstile/Workers, SMTP/Brevo-compatible relay, Sketchfab, CIMD public metadata | ORM-bound queries, fixed or allowlisted outbound destinations, TLS verification, scoped tokens, metadata-only quota records. Production database, SMTP, proxy, CDN, backup, and secret values were not available for inspection. |

The current worktree deletes `knowme_mcp/context.py`, `knowme_mcp/services/knowme_api.py`, their package initializers, and `knowme_mcp/requirements.txt` while the remaining middleware/tool files import those modules. The MCP service is therefore not runnable from this checkout as-is. These deletions predated this engagement and were preserved. The tracked versions were reviewed read-only for architecture context; no deployment was attempted. There are no tracked Render, Docker, Cloudflare, or GitHub Actions deployment files in the root checkout, so actual launch command, TLS termination, host allowlists, environment values, database TLS/backups, and CI secret permissions could not be verified.

### Findings

#### KNM-2026-01 - Pillow dependency range included an exploitable PNG EXIF CPU issue

- **Severity:** High when Pillow `<13.0.0` is installed; upstream CVSS 4.0 **7.1**.
- **Status:** Confirmed unsafe version range; fixed in manifest. Deployed runtime version is unverified.
- **Identifiers:** CVE-2026-96643, GHSA-g4qv-2jxx-769h, CWE-407 (Inefficient Algorithmic Complexity).
- **Evidence:** Before the fix, `requirements.txt` allowed Pillow 11.x and 12.x. The image handler accepts public PNG uploads and calls `ImageOps.exif_transpose` at `app.py:985`. The upstream advisory says crafted PNG eXIf data can make parsing quadratic and identifies 13.0.0 as patched. The requirement is now `Pillow>=13.0.0,<14.0` at `requirements.txt:15`; the local test environment has Pillow 13.0.0.
- **Preconditions and impact:** An attacker submits an accepted PNG while the service is running an affected Pillow version. A small upload can consume several seconds of CPU per request; this is an availability issue. Current deployed Pillow was not inspected, so production exploitation is not asserted.
- **Safe verification:** Checked the dependency range and local installed version. No crafted slow PNG was generated or processed.
- **Remediation:** Enforce the patched minimum in the package manifest. Keep the 2 MiB per-file, 8 MiB aggregate, 20-megapixel image limits.

#### KNM-2026-02 - Agent draft script could execute in the KNOWME origin when preview was opened directly

- **Severity:** Medium. No CVSS assigned because exploitability requires an owner-authorized draft and the owner opening its private URL.
- **Status:** Confirmed code weakness; fixed and regression-tested.
- **Identifier:** CWE-79 (Cross-site Scripting).
- **Evidence:** `integrations/routes.py:2082` serves validated Agent HTML and embeds its JavaScript. The owner workspace uses a sandboxed iframe, but the endpoint is also navigable as a top-level page. Before the fix, its response policy allowed inline scripts without a CSP sandbox; blacklist validation was not a JavaScript sandbox.
- **Preconditions and impact:** A project-scoped Agent saves a crafted draft and the owner opens the direct preview endpoint. The script then runs in the first-party origin with the browser's normal same-origin privileges. The owner-only route and other browser controls reduce exposure but do not make the direct response safe.
- **Safe reproduction:** A local synthetic draft with benign `document.title` JavaScript is fetched in the isolated route test. The test asserts that the response now includes `sandbox allow-scripts` and omits `allow-same-origin`.
- **Remediation:** `app.py:2285` adds CSP sandboxing to the preview document. Script execution remains available for the visual preview, while the document gets an opaque origin and cannot use the KNOWME origin's cookies/storage.

#### KNM-2026-03 - Project grant revocation did not cancel active internal Agent jobs

- **Severity:** Medium. No CVSS assigned; this is a timing-dependent post-revocation privacy/authorization gap.
- **Status:** Confirmed; fixed and regression-tested with synthetic records.
- **Identifier:** CWE-863 (Incorrect Authorization); CWE-362 (Race Condition) is relevant to the in-flight timing.
- **Evidence:** `app.py:3333` previously treated a task as canceled only when its `AgentJob` row had been explicitly marked canceled. `integrations/routes.py:2509` revoked tokens and the project grant but left running internal jobs and waiting approval JSON untouched. Tool execution itself rechecked grants, so the review did not establish a post-revocation tool write; the model loop could still send another prompt and pending approval context remained stored.
- **Preconditions and impact:** The owner revokes project access while an internal Agent task is running or waiting for approval. Additional provider calls could occur before task completion, and context remained available at rest.
- **Safe reproduction:** Tests use fake owners, projects, task rows, and synthetic approval context. They assert that revocation cancels the owned task, clears waiting approval context, and does not affect another user's task. A separate test verifies the runtime live-scope check fails after grant reduction.
- **Remediation:** `app.py:3107` rechecks identity, current grant scopes, profile assignment, and tool permissions during the task loop. `integrations/routes.py:80` cancels active jobs and clears approval payloads on grant revocation and profile updates/deletion. One provider request already in progress at the instant of revocation cannot be recalled; subsequent loop rounds stop.

#### KNM-2026-04 - AI prompt recipient was not clearly disclosed in the UI

- **Severity:** Medium privacy/transparency concern; no CVSS/CWE assigned.
- **Status:** Fixed in user-facing copy; source/localization regression test passes. Browser rendering was not independently exercised.
- **Evidence:** AI chat and Start Project prompts are sent to OpenRouter and the selected downstream model provider. Before this change, the UI warned against sharing sensitive information but did not clearly identify those recipients.
- **Preconditions and impact:** A user sends private material to the AI feature without seeing the provider path. This was a product privacy disclosure gap, not evidence of a credential leak or unauthorized provider endpoint.
- **Remediation:** Added recipient notices to chat and Start Project in English, Russian, and Armenian (`templates/base.html:112`, `templates/home.html:407`, `static/script.js:329,714,1094`, `static/js/start_project_3d.js:2485,2519,2553`). Provider credentials remain server-side and requests still use the fixed OpenRouter endpoint.

### Prior KMS findings: verified closed in the current worktree

| Prior finding | Current status and evidence |
|---|---|
| KMS-01 - Unbounded public form body | **Fixed and verified.** `app.py:103,174` applies a 12 MiB global cap; the AI endpoints keep tighter limits and the handler returns a static 413. Synthetic oversized form tests pass. |
| KMS-02 - Conditional debug mode | **Source guard fixed and tests pass; deployment setting still unverified.** Production detection, guarded Flask debug assignment, CLI rejection, and production server flags are at `app.py:110-164,4812`. The deployed environment must set `RENDER=true` or `APP_ENV=production`; the actual start command was unavailable. |
| KMS-03 - Session cookie could omit Secure | **Source setting fixed and tests pass; deployment marker still unverified.** Production cookie settings force Secure at `app.py:147-155,376`; HTTP/TLS edge behavior remains external. |
| KMS-04 - Admin contact table loaded without a page limit | **Fixed and verified.** `app.py:2034-2076` counts total rows and loads 50 ordered rows per page. Boundary, page ordering, and navigation tests pass. |

### Threat-model reference assessment

The OpenAI Hugging Face incident and technical report describe agents escaping intended network isolation, using a shared package service as an unintended communication channel, and reaching third-party systems. The Australia review describes an unauthenticated public server interface exposed to an AI agent. Anthropic's cybersecurity evaluation and unintended-action reviews describe unintended internet access, attacks on real systems, and models working around restrictions. These are threat-model references, not evidence that KNOWME has the same defects. KNOWME's external Agent tools are fixed and project-scoped, no arbitrary shell/network tool or shared writable Agent workspace was found, and project publication requires owner approval. The findings above arose from KNOWME's own code paths (preview isolation, revocation, provider disclosure) and a dependency version range. [OpenAI incident overview](https://openai.com/index/hugging-face-incident-and-the-road-ahead/), [technical report](https://cdn.openai.com/pdf/67869394-cb91-4c12-888c-5cbd85c7814c/OpenAI-Hugging-Face%20Incident-Technical-Report.pdf), [Services Australia review](https://www.pmc.gov.au/resources/rapid-review-australian-government-arrangements-ai-driven-cyber-incident/overview-incident), [Anthropic evaluation incidents](https://www.anthropic.com/news/investigating-incidents-cybersecurity-evals), [alignment assessment](https://www.anthropic.com/research/alignment-assessment-cybersecurity-incidents), and [unintended model actions](https://www.anthropic.com/research/investigating-unintended-model-actions).

The OpenAI Mixpanel incident was also used as a vendor-data-flow reference. No Mixpanel or comparable third-party analytics SDK/script was found in the reviewed web assets. That source is not evidence of analytics exposure in KNOWME. Anthropic's September 2026 threat-intelligence report and CVD dashboard support ongoing threat modeling and dependency review; neither is proof of a KNOWME finding. [OpenAI Mixpanel incident](https://openai.com/index/mixpanel-incident/), [Anthropic September 2026 threat report](https://www.anthropic.com/threat-intelligence-report-september-2026), and [Anthropic CVD dashboard](https://red.anthropic.com/2026/cvd/).

### Controls verified / not applicable

- **Authentication and authorization:** Admin password-hash login is rate limited. External OAuth uses PKCE S256, validated redirects/state, single-use hashed links and grants, token rotation, and live project scope checks. Internal tasks and MCP operations bind to verified identity/project. No password reset or self-service registration path was found. Production secret strength and email delivery settings were not inspected.
- **CSRF and browser controls:** Global Flask-WTF CSRF is enabled for browser mutations; OAuth/service CSRF exemptions are limited to protocol or secret-authenticated endpoints. Responses use CSP, `nosniff`, frame restrictions, referrer and permissions policies, and conditional HSTS. Turnstile is validated server-side against action and hostname and fails closed on verification errors. No production requests were made.
- **SQLi/BOLA/IDOR:** ORM expressions bind user values. Project and draft reads are grant scoped; admin image/package routes require admin access and project association. No exploitable SQL injection or cross-user object access was confirmed in source or isolated tests.
- **SSRF and outbound requests:** The submitted reference URL is stored for owner/admin display and is not fetched. Sketchfab requests use approved hosts and reject redirects; Cloudflare API calls use a fixed host; CIMD metadata fetch rejects non-global DNS, pins the resolved public address, requires HTTPS/443, disables redirects, and caps the response. No general user-controlled URL fetch or arbitrary Agent network tool was found.
- **RCE and file boundaries:** No subprocess, shell, `eval`, unsafe deserialization, or server-side execution of generated site code was found. Image uploads are normalized; Sketchfab archives are extracted through a constrained path/size implementation. Static sites are deployed to a separate Cloudflare Worker with restrictive CSP and only after an owner approval.
- **AI privacy and logging:** OpenRouter/API credentials stay server-side. Quota tables retain usage metadata and pseudonymous hashes, not chat text. Logs reviewed contain status/error classes rather than prompts or tokens. Internal approval jobs do store a resumable prompt/history tail until the request is resolved or expired; expiry cleanup is lazy. See residual risks below.
- **Email and integrations:** The SMTP service uses verified TLS, does not log one-time tokens, and normalizes recipient addresses. No webhook endpoint was found. SMTP/Brevo credentials and sender-domain verification remain external configuration checks.
- **Database and retention:** SQL echo is disabled and parameters are hidden. Test runs used only SQLite under memory/temp paths. Contact/project PII and AI usage metadata have no application retention/archival job in this checkout; database encryption, least-privilege role, backups, and deletion policies are not verifiable.
- **CORS/host/debug:** OAuth CORS is allowlist-based; static public assets use wildcard CORS but contain no user data. Proxy trust count must match the real ingress. The app refuses debug/Flask CLI behavior only when its production flag is detected.

### Dependency and CI/CD assessment

The main `requirements.txt` contains mostly exact pins; Pillow was the exception material to this review and its lower bound is now fixed. Local versions checked included Pillow 13.0.0, Flask 3.1.3, Werkzeug 3.1.9, SQLAlchemy 2.0.52, and cryptography 47.0.0. `pip check` reported no broken requirements. The published Pillow advisory marks versions `>=11.0.0,<13.0.0` affected and 13.0.0 patched; no affected version was installed or exercised. [GHSA-g4qv-2jxx-769h / CVE-2026-96643](https://github.com/advisories/GHSA-g4qv-2jxx-769h).

`pip-audit` was not installed, there is no tracked lockfile, and the current MCP service requirements manifest is deleted in the worktree. Therefore a complete CVE/GHSA scan and supply-chain review were not possible. No tracked GitHub Actions workflow, Dockerfile, Render manifest, or Cloudflare deployment manifest was found. No production secrets were scanned by printing or opening `.env`; no secret value was exposed.

### Residual risks and required production checks

1. **MCP service checkout/deployment blocker:** restore or deliberately replace the deleted support modules and separate MCP requirements before deploying this worktree. The MCP e2e suite is the one skipped test because it requires the separate MCP service environment.
2. **Render/runtime settings:** verify production sets `RENDER=true` or `APP_ENV=production`, uses a production WSGI server, sets `AI_TRUSTED_PROXY_COUNT` to the verified proxy count, configures shared `RATELIMIT_STORAGE_URI`, and has an HTTPS redirect/TLS/HSTS path. None were accessible here.
3. **Secrets and external configuration:** verify strong independent `SECRET_KEY`, `AGENT_TOKEN_PEPPER`, internal API secret, Turnstile pair/hostnames, server-side OpenRouter keys, Cloudflare credentials, and SMTP/TLS sender configuration. No production rotation is indicated by this source review; rotate only if separate evidence shows exposure. No external setting was changed.
4. **Approval context retention:** `AgentJob` waiting-approval records contain resumable history/context. The 15-minute expiration is checked when a job is revisited and then cleared; an abandoned record can remain longer without a scheduled cleanup. Add a production DB retention task/TTL and confirm backup retention for such records.
5. **Database data governance:** public contact/project records and AI usage metadata have no retention job; set retention, deletion, backup protection, and least-privilege DB controls operationally.
6. **In-flight provider calls:** revocation stops later model rounds and tools, but an OpenRouter call already sent before revocation cannot be recalled. Provider retention/processing terms are external to this code.
7. **Supply chain:** run an approved advisory scanner/lockfile workflow for both the Flask and MCP environments once the MCP manifest is restored. No package installation was performed during this audit.

### Verification summary

Command (configured PyCharm Python 3.15 environment): `python -m unittest tests.test_ai_quota integrations.tests.test_email_service integrations.tests.test_migrate integrations.tests.test_oauth_cimd integrations.tests.test_security integrations.tests.test_sketchfab_import_safety integrations.tests.test_website_validator` — **108 tests, 107 passed, 1 skipped**. Tests use synthetic data, mocked provider/SMTP calls, and temporary SQLite; no `.env`, live database, Render, Cloudflare, OpenRouter, SMTP, Sketchfab, or production service was accessed. `pip check` passed. `git diff --check` found no whitespace errors; Git emitted only line-ending normalization warnings.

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
