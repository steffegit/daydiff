# Contributing to Daydiff

Thanks for helping make Daydiff better.

## Ground rules

- Be respectful and constructive.
- Keep the community core under Apache-2.0. Do not add code copied from incompatible licenses.
- Do not commit real user transcripts, credentials, customer data, or production Jira tokens. Use synthetic fixtures.
- Security issues: follow `SECURITY.md` instead of opening a public exploit issue.

## Development

```bash
npm ci
npm run typecheck
npm test
npm run test:e2e
npm run test:docker   # requires Docker
npm run demo          # local synthetic demo
```

For Blood rewrite work see `docs/blood-rewrite.md` and the `blood-rewrite` branch.

## Sign-off

Sign commits to certify the Developer Certificate of Origin (https://developercertificate.org/):

```bash
git commit -s -m "Describe your change"
```

Core contributions are licensed under Apache-2.0. Contributions inside `commercial/` require a separate written agreement with the maintainer because those files are commercial-licensed.

## Pull requests

- Explain the user problem, the change, and tests run.
- Keep changes focused; preserve existing user edits and data migrations.
- Update docs/tests when behavior or commands change.
- Do not claim an integration is connected/tested when it is only mocked.
