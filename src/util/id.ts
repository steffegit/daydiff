import { createHash, randomBytes } from 'node:crypto';

export function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}_${digest(parts.join('\u001f')).slice(0, 24)}`;
}

export function sessionToken(): string {
  return randomBytes(32).toString('base64url');
}
