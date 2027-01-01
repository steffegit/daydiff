import type {
  ProviderCatalogResponse, ProviderId, ProviderImportResult, ProviderPreview, ProviderStatus,
  ReviewExclusion, ReviewExclusionKind,
} from '../contracts.js';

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

export function fetchProviders(profileId?: string): Promise<ProviderCatalogResponse> {
  const query = profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
  return api<ProviderCatalogResponse>(`/api/providers${query}`);
}

export function previewProviderAccess(profileId: string, providerId: ProviderId, locator?: string): Promise<ProviderPreview> {
  return api<ProviderPreview>('/api/providers/preview', {
    method: 'POST', body: { profileId, providerId, ...(locator ? { locator } : {}) },
  });
}

export function setProviderEnabled(profileId: string, providerId: ProviderId, enabled: boolean, locator?: string | null): Promise<ProviderCatalogResponse & { provider: ProviderStatus }> {
  return api<ProviderCatalogResponse & { provider: ProviderStatus }>('/api/providers/preferences', {
    method: 'POST', body: { profileId, providerId, enabled, ...(locator === undefined ? {} : { locator }) },
  });
}

export function setProviderPreferences(
  profileId: string,
  providers: Array<{ providerId: ProviderId; enabled: boolean; locator?: string | null }>,
): Promise<ProviderCatalogResponse> {
  return api<ProviderCatalogResponse>('/api/providers/preferences', {
    method: 'POST', body: { profileId, providers },
  });
}

export function importProviderSource(
  profileId: string,
  providerId: ProviderId,
  input: { consent: boolean; locator?: string; hidden?: boolean },
): Promise<ProviderImportResult> {
  return api<ProviderImportResult>('/api/providers/import', {
    method: 'POST', body: { profileId, providerId, ...input },
  });
}

export function fetchReviewExclusions(profileId: string): Promise<{ schemaVersion: string; profileId: string; exclusions: ReviewExclusion[] }> {
  return api(`/api/exclusions?profileId=${encodeURIComponent(profileId)}`);
}

export function addReviewExclusion(
  profileId: string,
  input: { kind: ReviewExclusionKind; value: string; providerId?: ProviderId | null },
): Promise<{ schemaVersion: string; exclusion: ReviewExclusion }> {
  return api('/api/exclusions', { method: 'POST', body: { profileId, ...input } });
}

export function removeReviewExclusion(profileId: string, exclusionId: string): Promise<{ ok: true }> {
  return api(`/api/exclusions/${encodeURIComponent(exclusionId)}?profileId=${encodeURIComponent(profileId)}`, { method: 'DELETE' });
}
