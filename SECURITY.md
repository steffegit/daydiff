# Security Policy

## Reporting a vulnerability

Please do not open a public issue with exploit details. Use GitHub's private vulnerability reporting on this repository (Security → Report a vulnerability) or contact the repository owner privately.

Include affected version, reproduction steps, impact, and any suggested fix. We aim to acknowledge reports within a few business days.

## Scope and design boundaries

- The review server binds loopback only and requires a per-session token.
- MCP HTTP requires a bearer token and Host/Origin checks; do not expose it publicly without TLS and access control.
- Jira credentials are read from environment variables and never stored or logged.
- The local SQLite database is not encrypted at rest; use OS account and full-disk encryption.
- Redaction is pattern-based and imperfect; review previews before sharing.

See `docs/privacy.md` for details. The Docker Jira mock is synthetic test infrastructure and must not be used as a production Jira service.
