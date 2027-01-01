import type { JiraDeliveryPayload } from '../contracts.js';

export type JiraErrorCode =
  | 'NOT_CONFIGURED' | 'INVALID_URL' | 'AUTH_EXPIRED' | 'PERMISSION_DENIED' | 'NOT_FOUND'
  | 'RATE_LIMITED' | 'VALIDATION' | 'TIMEOUT' | 'NETWORK' | 'SERVER_ERROR' | 'HTTP_ERROR';

export class JiraApiError extends Error {
  constructor(
    readonly code: JiraErrorCode,
    message: string,
    readonly status: number | null = null,
    readonly retryAfter: string | null = null,
  ) { super(message); }
}

export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface JiraMyself {
  accountId: string;
  displayName: string;
  emailAddress?: string;
  timeZone?: string;
  active?: boolean;
}

export interface JiraServerInfo {
  baseUrl?: string;
  version?: string;
  serverTitle?: string;
  deploymentType?: string;
}

export interface JiraConfiguration {
  timeTrackingEnabled: boolean;
  timeTrackingConfiguration?: Record<string, unknown>;
}

export interface JiraPermissions {
  permissions: Record<string, { havePermission: boolean; key?: string; name?: string }>;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    project?: { id?: string; key?: string; name?: string };
    status?: { name?: string };
    timetracking?: {
      originalEstimate?: string;
      remainingEstimate?: string;
      timeSpent?: string;
      originalEstimateSeconds?: number;
      remainingEstimateSeconds?: number;
      timeSpentSeconds?: number;
    };
  };
}

export interface JiraWorklog {
  id: string;
  issueId?: string;
  self?: string;
  author?: { accountId?: string; displayName?: string };
  updateAuthor?: { accountId?: string; displayName?: string };
  started?: string;
  timeSpentSeconds?: number;
  timeSpent?: string;
  comment?: unknown;
  created?: string;
  updated?: string;
}

export interface JiraWorklogPage {
  startAt: number;
  maxResults: number;
  total: number;
  worklogs: JiraWorklog[];
}

export interface JiraConfigReport {
  baseUrl: string;
  email: string;
  apiTokenConfigured: boolean;
  timeoutMs: number;
}

function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try { url = new URL(raw.trim()); }
  catch { throw new JiraApiError('INVALID_URL', 'JIRA_BASE_URL is not a valid URL'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new JiraApiError('INVALID_URL', 'JIRA_BASE_URL must use https');
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  if (url.protocol === 'http:' && !local) throw new JiraApiError('INVALID_URL', 'JIRA_BASE_URL must use https except for a localhost mock');
  if (url.username || url.password || url.search || url.hash) throw new JiraApiError('INVALID_URL', 'JIRA_BASE_URL must not include credentials, query or fragment');
  if (url.pathname !== '/' && url.pathname !== '') throw new JiraApiError('INVALID_URL', 'JIRA_BASE_URL must be the site origin without a path');
  return url.origin;
}

export function jiraConfigFromEnv(env: NodeJS.ProcessEnv = process.env): JiraConfig | null {
  const baseUrl = env.JIRA_BASE_URL?.trim();
  const email = env.JIRA_EMAIL?.trim();
  const apiToken = env.JIRA_API_TOKEN?.trim();
  if (!baseUrl && !email && !apiToken) return null;
  if (!baseUrl || !email || !apiToken) {
    throw new JiraApiError('NOT_CONFIGURED', 'Set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN together');
  }
  return { baseUrl: normalizeBaseUrl(baseUrl), email, apiToken, timeoutMs: Number(env.JIRA_TIMEOUT_MS ?? 15_000) };
}

export function describeJiraEnvironment(env: NodeJS.ProcessEnv = process.env): JiraConfigReport | null {
  try {
    const config = jiraConfigFromEnv(env);
    if (!config) return null;
    return { baseUrl: config.baseUrl, email: config.email, apiTokenConfigured: true, timeoutMs: config.timeoutMs ?? 15_000 };
  } catch {
    return null;
  }
}

export class JiraClient {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly email: string;
  private readonly apiToken: string;
  private readonly fetchImpl: typeof fetch;
  private readonly authorization: string;

  constructor(config: JiraConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.email = config.email;
    this.apiToken = config.apiToken;
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.authorization = `Basic ${Buffer.from(`${this.email}:${this.apiToken}`, 'utf8').toString('base64')}`;
  }

  private async request<T>(method: string, path: string, options: { query?: Record<string, string>; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: this.authorization,
          Accept: 'application/json',
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          'User-Agent': 'Daydiff/0.1 JiraCloudRESTv3',
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
        redirect: 'error',
      });
    } catch (error) {
      if (controller.signal.aborted) throw new JiraApiError('TIMEOUT', `Jira request timed out after ${options.timeoutMs ?? this.timeoutMs} ms`);
      const cause = error instanceof Error ? error.message : 'Network request failed';
      throw new JiraApiError('NETWORK', `Jira request failed before a response: ${cause}`);
    } finally {
      clearTimeout(timeout);
    }
    let text = '';
    try { text = await response.text(); }
    catch { throw new JiraApiError('NETWORK', 'Jira response was interrupted'); }
    let parsed: unknown = null;
    if (text) {
      try { parsed = JSON.parse(text); } catch { parsed = null; }
    }
    if (!response.ok) {
      const detail = parsed && typeof parsed === 'object' ? parsed as { errorMessages?: string[]; message?: string; errors?: Record<string, string> } : null;
      const message = detail?.message
        ?? detail?.errorMessages?.join('; ')
        ?? (detail?.errors ? Object.values(detail.errors).join('; ') : '')
        ?? '';
      const suffix = message ? `: ${message}` : '';
      const status = response.status;
      if (status === 401) throw new JiraApiError('AUTH_EXPIRED', `Jira authentication expired or is invalid (401)${suffix}`, status);
      if (status === 403) throw new JiraApiError('PERMISSION_DENIED', `Jira denied permission (403)${suffix}`, status);
      if (status === 404) throw new JiraApiError('NOT_FOUND', `Jira resource was not found (404)${suffix}`, status);
      if (status === 429) throw new JiraApiError('RATE_LIMITED', `Jira rate limit reached (429)${suffix}`, status, response.headers.get('retry-after'));
      if (status === 400 || status === 422) throw new JiraApiError('VALIDATION', `Jira rejected the request (${status})${suffix}`, status);
      if (status >= 500) throw new JiraApiError('SERVER_ERROR', `Jira server error (${status})${suffix}`, status);
      throw new JiraApiError('HTTP_ERROR', `Jira returned HTTP ${status}${suffix}`, status);
    }
    if (parsed === null) throw new JiraApiError('SERVER_ERROR', 'Jira returned a non-JSON response', response.status);
    return parsed as T;
  }

  getMyself(): Promise<JiraMyself> { return this.request('GET', '/rest/api/3/myself'); }
  getServerInfo(): Promise<JiraServerInfo> { return this.request('GET', '/rest/api/3/serverInfo'); }
  getConfiguration(): Promise<JiraConfiguration> { return this.request('GET', '/rest/api/3/configuration'); }
  getMyPermissions(permissions: string[], projectKey?: string): Promise<JiraPermissions> {
    return this.request('GET', '/rest/api/3/mypermissions', {
      query: { permissions: permissions.join(','), ...(projectKey ? { projectKey } : {}) },
    });
  }
  getIssue(issueKey: string): Promise<JiraIssue> {
    return this.request('GET', `/rest/api/3/issue/${encodeURIComponent(issueKey)}`, { query: { fields: 'summary,project,status,timetracking' } });
  }
  async getWorklogs(issueKey: string): Promise<JiraWorklog[]> {
    const worklogs: JiraWorklog[] = [];
    let startAt = 0;
    for (let page = 0; page < 50; page += 1) {
      const result = await this.request<JiraWorklogPage>('GET', `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog`, {
        query: { startAt: String(startAt), maxResults: '100' },
      });
      worklogs.push(...(result.worklogs ?? []));
      startAt += result.worklogs?.length ?? 0;
      if (startAt >= (result.total ?? worklogs.length) || (result.worklogs?.length ?? 0) === 0) break;
    }
    return worklogs;
  }
  addWorklog(issueKey: string, payload: JiraDeliveryPayload): Promise<JiraWorklog> {
    return this.request('POST', `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog`, {
      query: { adjustEstimate: payload.adjustEstimate, notifyUsers: 'false' },
      body: { started: payload.started, timeSpentSeconds: payload.timeSpentSeconds, comment: payload.comment },
    });
  }
  updateWorklog(issueKey: string, worklogId: string, payload: JiraDeliveryPayload): Promise<JiraWorklog> {
    return this.request('PUT', `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog/${encodeURIComponent(worklogId)}`, {
      query: { adjustEstimate: payload.adjustEstimate, notifyUsers: 'false' },
      body: { started: payload.started, timeSpentSeconds: payload.timeSpentSeconds, comment: payload.comment },
    });
  }
}

export function buildWorklogComment(description: string): JiraDeliveryPayload['comment'] {
  return {
    type: 'doc', version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: description }] }],
  };
}

export function commentText(comment: unknown): string {
  if (!comment || typeof comment !== 'object') return '';
  const node = comment as { text?: unknown; content?: unknown };
  if (typeof node.text === 'string') return node.text;
  if (Array.isArray(node.content)) return node.content.map((child) => commentText(child)).filter(Boolean).join(' ');
  return '';
}
