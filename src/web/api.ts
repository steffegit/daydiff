const TOKEN_KEY = 'daydiff.sessionToken';
const params = new URLSearchParams(window.location.search);
const urlToken = params.get('token');
if (urlToken) sessionStorage.setItem(TOKEN_KEY, urlToken);

export function getToken(): string { return sessionStorage.getItem(TOKEN_KEY) ?? ''; }
export function hasToken(): boolean { return getToken().length > 0; }

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers: {
      'X-Daydiff-Token': getToken(),
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const payload = await response.json() as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, payload.error ?? `Request failed (${response.status})`);
  return payload;
}
