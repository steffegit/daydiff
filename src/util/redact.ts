import { homedir } from 'node:os';

const REDACTIONS: Array<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted-token]'],
  [/\b(?:sk|pk|api|key|token)[-_][A-Za-z0-9_-]{12,}\b/gi, '[redacted-token]'],
  [/\b(?:password|passwd|secret|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]'.replace('$1', 'credential')],
  [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]'],
  [/\b(?:\d[ -]*?){13,19}\b/g, '[redacted-number]'],
  [/\b[a-f0-9]{32,}\b/gi, '[redacted-digest]'],
];

export const MAX_STORED_SNIPPET_CHARS = 4_000;

export function redactText(input: string, maximum = MAX_STORED_SNIPPET_CHARS): string {
  let result = input.replaceAll(homedir(), '~');
  for (const [pattern, replacement] of REDACTIONS) result = result.replace(pattern, replacement);
  return result.slice(0, maximum);
}

export function redactExcerpt(input: string, maximum = 360): string {
  const redacted = redactText(input).replace(/\s+/g, ' ').trim();
  return redacted.length > maximum ? `${redacted.slice(0, maximum - 1)}…` : redacted;
}
