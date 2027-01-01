import { realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Profile } from '../contracts.js';

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

export function canonicalAuthorizedPath(profile: Profile, requested: string, consent: boolean): string {
  if (!consent) throw new Error('Explicit consent is required to read this path');
  const canonical = realpathSync(resolve(requested));
  const authorized = profile.authorizedRoots.some((root) => {
    try { return inside(realpathSync(resolve(root)), canonical); } catch { return false; }
  });
  if (!authorized) throw new Error(`Path is outside the approved canonical roots for profile ${profile.id}`);
  return canonical;
}

export function availabilityOnly(locator: string): boolean {
  try { statSync(locator); return true; } catch { return false; }
}
