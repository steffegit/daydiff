#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const version = pkg.version;
if (!existsSync(resolve(root, 'dist/node/cli/main.js')) || !existsSync(resolve(root, 'dist/web/index.html'))) {
  throw new Error('Built app is missing; run npm run build first');
}
const stageRoot = resolve(root, 'release/portable');
const stage = resolve(stageRoot, `daydiff-${version}`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const entry of ['dist/node', 'dist/web', 'migrations', 'fixtures/demo', 'skills', 'docs', 'package.json', 'package-lock.json', 'README.md', 'LICENSE', 'PROGRESS.md', 'PROGRESS-B.md']) {
  const source = resolve(root, entry);
  if (existsSync(source)) cpSync(source, resolve(stage, entry), { recursive: true });
}
mkdirSync(resolve(stage, 'bin'), { recursive: true });
const launcher = `#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ ! -d "$ROOT/node_modules/better-sqlite3" ]; then
  echo "Daydiff dependencies are not installed. Run: $ROOT/install.sh" >&2
  exit 1
fi
exec node "$ROOT/dist/node/cli/main.js" "$@"
`;
writeFileSync(resolve(stage, 'bin/daydiff'), launcher, { mode: 0o755 });
chmodSync(resolve(stage, 'bin/daydiff'), 0o755);
const installer = `#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required." >&2
  exit 1
fi
MAJOR=$(node -p "Number(process.versions.node.split('.')[0])")
if [ "$MAJOR" -lt 22 ]; then
  echo "Node.js 22 or newer is required (found $(node --version))." >&2
  exit 1
fi
cd "$ROOT"
npm ci --omit=dev
echo "Installed Daydiff. Try: $ROOT/bin/daydiff demo"
echo "For the review UI run: $ROOT/bin/daydiff review --profile work --open"
`;
writeFileSync(resolve(stage, 'install.sh'), installer, { mode: 0o755 });
chmodSync(resolve(stage, 'install.sh'), 0o755);
const readme = `# Daydiff portable POSIX bundle (BSD/Linux/macOS)

Electron does not publish native desktop builds for FreeBSD, OpenBSD or NetBSD. This bundle runs the same Daydiff CLI, local review UI and MCP server using Node.js 22+ on POSIX systems, including BSD.

1. Install Node.js 22+ and npm using your OS packages.
2. Run \`./install.sh\` once in this directory (runs \`npm ci --omit=dev\`, building better-sqlite3 for this machine).
3. Run \`./bin/daydiff demo --no-serve\` for the synthetic fixture, or \`./bin/daydiff review --profile work --open\` for the local UI.
4. MCP: \`./bin/daydiff mcp --profile work\`.
`;
writeFileSync(resolve(stage, 'BSD-README.md'), readme);
mkdirSync(resolve(root, 'release'), { recursive: true });
const archive = resolve(root, `release/daydiff-${version}-bsd-portable.tar.gz`);
rmSync(archive, { force: true });
const tar = spawnSync('tar', ['-czf', archive, '-C', stageRoot, `daydiff-${version}`], { stdio: 'inherit' });
if (tar.status !== 0) throw new Error('tar failed');
process.stdout.write(`Wrote ${archive}\n`);
