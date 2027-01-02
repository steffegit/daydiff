/** An error with a stable code that agents and scripts can branch on. */
export class DaydiffToolError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

/** Map any thrown value to a stable error code, shared by the CLI, the agent CLI and MCP. */
export function errorCode(error: unknown): { code: string; message: string } {
  const message = error instanceof Error ? error.message : 'Unknown failure';
  const code = typeof (error as { code?: unknown } | null)?.code === 'string' ? (error as { code: string }).code : null;
  if (code && /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(code)) return { code, message };
  if (/consent/i.test(message)) return { code: 'E_CONSENT', message };
  if (/outside the approved|canonical roots|symlink/i.test(message)) return { code: 'E_PATH', message };
  if (/expired|stale/i.test(message)) return { code: 'E_SELECTION_STALE', message };
  if (/cross-profile/i.test(message)) return { code: 'E_CROSS_PROFILE', message };
  if (/Profile not found/i.test(message)) return { code: 'E_PROFILE_NOT_FOUND', message };
  if (/Selection not found/i.test(message)) return { code: 'E_SELECTION_NOT_FOUND', message };
  if (/not found|missing|unavailable/i.test(message)) return { code: 'E_NOT_FOUND', message };
  if (/Policy|schemaVersion|hourlyCostRate|effectiveTo|projects\[|rules\[/i.test(message)) return { code: 'E_POLICY', message };
  if (/header must|Invalid work date|Invalid timestamp|must be|required/i.test(message)) return { code: 'E_VALIDATION', message };
  return { code: 'E_INTERNAL', message };
}
