# Licensing model (open core)

Daydiff uses an **open-core** model so the core stays free and auditable while future team/enterprise options can fund development.

> This is a project policy summary, not legal advice. Have a lawyer review the final license texts, contribution terms, and commercial contracts before selling licenses or launching a paid service.

## What is open source

The community core is licensed under **Apache License 2.0** (`LICENSE`). That includes the current repository outside `commercial/`:

- local review UI, CLI, SQLite storage and deterministic reports
- source adapters, time reconstruction, allocation review and CSV
- local MCP server (stdio + token-protected Streamable HTTP)
- Jira Cloud worklog workflow, reconciliation and Docker mock
- desktop shell and packaging scripts
- tests, fixtures and documentation

Apache-2.0 lets anyone use, modify, redistribute, and commercialize the core, including as part of a commercial service, with patent protection and attribution requirements. This maximizes adoption and makes the project genuinely open source under an OSI-approved license.

## What can be paid

Future files under `commercial/` (or explicitly marked commercial) are licensed separately under `LICENSE-COMMERCIAL.md`. Planned commercial options:

| Option | Why teams may pay |
|---|---|
| Hosted/managed MCP relay | Connect cloud agents without running a tunnel yourself |
| SSO/SCIM, RBAC, audit | Organization identity and access controls |
| Shared project register, approvals, period locks | Multi-user finance/PMO workflows |
| Enterprise retention and accounting export mappings | Compliance and ERP/accounting integration |
| Signed/notarized builds, priority support, custom integrations | Procurement and production support |

The currently shipped local MCP and Jira integration remain open source; they are not retroactively moved behind a paywall.

## Trademarks and brand

Apache-2.0 does not grant trademark rights. The Daydiff name, wordmark, and logo are covered by `TRADEMARKS.md` so forks cannot confuse users. The logo source is in `docs/assets/`.

## Contributions

- Core contributions are accepted under Apache-2.0 via the Developer Certificate of Origin (`git commit -s`). See `CONTRIBUTING.md`.
- Contributions to `commercial/` require a separate written agreement because those files are distributed under commercial terms.
- If you later want to relicense community contributions under different terms, you would need a contributor license agreement (CLA) or copyright assignment; do not assume that is in place now.

## Suggested commercial setup checklist

1. Finalize `LICENSE-COMMERCIAL.md` with counsel; add an order form / EULA and privacy policy if offering hosted services.
2. Decide pricing (for example a free community core, a per-seat Team plan, and an Enterprise plan with SSO/audit/support).
3. Keep commercial code in `commercial/` with clear headers and never mix it into Apache-licensed files.
4. Add license-key entitlement checks only in commercial modules; keep the core fully functional offline.
5. Add a CLA only if dual-licensing community contributions is needed; otherwise keep Apache-2.0 + DCO.
6. Use a company entity for invoicing, taxes, and contracts before accepting payment.
