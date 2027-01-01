#!/usr/bin/env node
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const release = resolve(root, 'release');
const targetArch = process.env.TARGET_ARCH ?? (process.arch === 'arm64' ? 'arm64' : 'x64');
if (!existsSync(release)) throw new Error('release directory is missing; build the Linux desktop target first');
const candidates = readdirSync(release)
  .filter((name) => name.endsWith('unpacked'))
  .map((name) => resolve(release, name))
  .filter((path) => statSync(path).isDirectory() && existsSync(resolve(path, 'daydiff')));
const match = candidates.find((path) => {
  const name = path.split('/').pop() ?? '';
  if (targetArch === 'arm64') return name.includes('arm64');
  return !name.includes('arm64') && !name.includes('armv7l');
});
if (!match) throw new Error(`No Linux unpacked app found for ${targetArch}. Found: ${candidates.join(', ') || '(none)'}`);
const destination = resolve(root, 'packaging/flatpak/app');
rmSync(destination, { recursive: true, force: true });
cpSync(match, destination, { recursive: true, verbatimSymlinks: true });
process.stdout.write(`Prepared Flatpak source from ${match} -> ${destination}\n`);
