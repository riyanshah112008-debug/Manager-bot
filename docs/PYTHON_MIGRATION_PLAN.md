# Starry Python migration

## Status

**Phase 0 inventory is complete. Phase 1 runtime foundation is being introduced alongside the existing application. No production cutover has occurred.**

The current canonical application remains the Node.js implementation on the existing Render service. The Python runtime in this branch is a parallel foundation, not a replacement yet. The existing Dockerfile and Render blueprint are deliberately unchanged.

## Repository inventory (main branch baseline)

The recursive Git tree contained 374 tracked files:

| Extension / type | Count |
|---|---:|
| JavaScript | 275 |
| HTML | 32 |
| Python | 5 |
| JSON | 8 |
| CSS | 5 |
| YAML/YML | 5 |
| Shell scripts | 5 |
| Markdown | 7 |
| Images (GIF/JPG) | 22 |
| Other configuration / project files | 10 |

The JavaScript footprint includes the Discord gateway, command bundles and individual commands, event and feature modules, Mongoose models, web/API server, OAuth and Turnstile, Spotify, music/audio, automation, and browser dashboard code.

Existing Python files are not a completed port:
- app.py is a separate Flask experiment with in-memory records and a different Discord OAuth flow.
- app_test.py is mock-only and must never be used as a production authentication source.
- phone-db/sqlite_store.py is a local SQLite/outbox foundation, not the authoritative bot database.
- src/utils/streamResolver.py is a media resolver helper.
These components need integration review before reuse.

## Target architecture

- **Web/API:** FastAPI with explicit route modules and server-side authorization dependencies.
- **Discord gateway:** discord.py with explicit intents, slash/prefix command contracts, and modular Cogs/extensions.
- **Persistence:** a repository/service layer that initially adapts the existing MongoDB and JSON-backed domains. Database technology changes are separate from language migration.
- **Music:** a separately validated Lavalink/Wavelink adapter. Node Kazagumo/Shoukaku behavior is not assumed to have a drop-in Python equivalent.
- **Dashboard:** retain the current public assets initially; port its existing API contracts and authorization checks before changing browser behavior.
- **Operations:** one Render-hosted application, health/readiness endpoints, structured redacted logging, graceful shutdown, and secret-only environment configuration.

## Migration phases

### Phase 0 — inventory and contract capture
- Enumerate all tracked source files and dependencies.
- Map Discord command names, options, permissions, component custom IDs, event handlers, and module initializers.
- Map HTTP routes, request/response shapes, session cookies, OAuth grants, CSRF/origin rules, and guild ownership checks.
- Map MongoDB models, inline schemas, queries, indexes, JSON stores, and transaction assumptions.
- Record the current test suites and production smoke-test cases.

### Phase 1 — Python runtime foundation
- Add starry_py package, validated settings, FastAPI app shell, and Discord gateway host.
- Add an isolated Python test suite and Python CI job.
- Add a staging-only Dockerfile.python.
- Continue serving existing public assets while feature/API parity is unimplemented.
- Do not change Render's dockerfilePath, environment variable names, or production service.

### Phase 2 — web and identity parity
- Port Discord OAuth state and callback handling with strict redirect allowlists and one-time state/grants.
- Port Cloudflare Turnstile server verification and replay protection.
- Port sessions, CSRF, security headers, rate limits, CORS/origin validation, and secure cookie behavior.
- Port dashboard routes in groups, preserving response contracts and per-guild authorization.
- Add tests for BOLA/IDOR, XSS, CSRF, injection, malformed payloads, replay, and rate-limit bypasses.

### Phase 3 — bot and data parity
- Port command/event contracts into Python Cogs/extensions.
- Preserve required Discord intents, permissions, cooldowns, ephemeral response semantics, persistent views, and interaction lifetime behavior.
- Port models and business logic through repositories, retaining compatible data schemas.
- Use shadow reads and comparison tests before any write-path switch.
- Preserve multi-bot behavior and shared settings contracts.

### Phase 4 — music and external integrations
- Validate Wavelink/Lavalink node lifecycle, search and source extraction, Spotify URI metadata, queue semantics, filters/EQ, 24/7 voice behavior, reconnects, and audio quality.
- Port Spotify OAuth account connection separately from playback.
- Port Gemini, payment, translation, Firebase relay, and other outbound API clients with bounded timeouts and secret hygiene.

### Phase 5 — parity, staging, and cutover
- Run the legacy JavaScript suites and Python suites throughout migration.
- Add contract tests that compare old and new JSON responses and permission decisions.
- Build and boot the Python Docker image in CI.
- Test staging OAuth, guild authorization, bot gateway, DB, dashboard actions, and music.
- Keep production on the existing image until all required parity gates pass.
- Cut over only with a documented rollback path and explicit verification of Render environment configuration.

## Non-negotiable migration rules

1. Do not delete or disable the Node.js implementation until each feature has a verified Python replacement.
2. Do not replace working OAuth with the older Flask experiment or mock authentication.
3. Do not expose tokens, OAuth secrets, database URIs, Firebase credentials, or exception details through API responses/logs.
4. Do not change live MongoDB data, Firestore configuration, or hosting secrets as part of code translation.
5. Do not report a feature as migrated because a placeholder route or button exists.
6. Do not cut over merely because the Python health endpoint returns HTTP 200. A healthy web process is not proof that Discord, database, OAuth, dashboard, or music features are healthy.
7. Every migration slice must include tests and a rollback-safe path.

## Current Python ports

The first two migration slices now have Python implementations and isolated tests:

- **Foundational runtime:** FastAPI health/readiness process, environment validation, optional discord.py gateway shell, and unchanged public website asset serving.
- **Discord safety policies:** strict snowflake input validation and reply-mention suppression, preserving explicit mention allowlists.
- **OAuth/Turnstile primitives:** SHA-256 hashed OAuth state grants, one-time atomic state consumption, one-time hashed handoff redemption, server-side Turnstile Siteverify calls, exact hostname/action checks, hashed replay claims, and short-lived TTL records.
- **CI:** independent Python lint/test/compile/Docker build checks, alongside the existing Node.js syntax and deterministic regression suite.
- **Domain/security policies:** premium audio bitrate caps, exact dashboard origin allowlist normalization, premium order owner/admin authorization, and executable prefix-command guard.

The OAuth/Turnstile primitives currently accept an async document-collection interface. They are not yet wired to production routes, sessions, or a live MongoDB adapter. No actual OAuth login is claimed as migrated until the Python route layer and integration tests are completed.

The Python package now includes parity-tested versions of two isolated legacy policies: strict Discord snowflake validation used for safe identifier filtering, and the prefix-reply mention policy that disables implicit reply-author pings while retaining explicit mention allowlists. The corresponding JavaScript code remains in place and its original regression coverage is unchanged.

## Current limitations

The initial Python runtime only establishes configuration, HTTP process health, optional Discord gateway startup, and static website serving. It does not yet implement the existing authenticated dashboard APIs, Discord commands/events, data models, music subsystem, Spotify integration, payments, or other bot features. The Render deployment remains Node.js until these are completed and reviewed.
