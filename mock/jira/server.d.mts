export interface MockJiraOptions {
  port?: number;
  host?: string;
  email?: string;
  token?: string;
  displayName?: string;
  accountId?: string;
  timeZone?: string;
  timeTrackingEnabled?: boolean;
  denyWork?: boolean;
  denyBrowse?: boolean;
  delayPostMs?: number;
  delayPutMs?: number;
  rateLimitNextPost?: boolean;
  serverErrorNextPost?: boolean;
  baseUrl?: string | null;
  title?: string;
  issues?: Array<{
    id: string; key: string; summary: string; projectKey: string; projectName: string;
    status: string; remainingEstimateSeconds: number; timeSpentSeconds: number;
  }>;
}

export interface MockJiraWorklog {
  id: string; issueId: string; issueKey: string; self: string;
  author: { accountId: string; displayName: string; active: boolean };
  updateAuthor: { accountId: string; displayName: string; active: boolean };
  started: string; timeSpentSeconds: number; timeSpent: string; comment: unknown; created: string; updated: string;
}

export interface MockJiraHandle {
  url: string;
  port: number;
  options: Required<Pick<MockJiraOptions, 'timeTrackingEnabled' | 'denyWork' | 'denyBrowse' | 'delayPostMs' | 'delayPutMs' | 'rateLimitNextPost' | 'serverErrorNextPost'>> & {
    email: string; token: string; accountId: string; displayName: string; timeZone: string;
  };
  state: {
    issues: Map<string, { id: string; key: string; summary: string; projectKey: string; projectName: string; status: string; remainingEstimateSeconds: number; timeSpentSeconds: number }>;
    worklogs: Map<string, MockJiraWorklog>;
    nextWorklogId: number;
    requests: Array<{ method: string; path: string }>;
  };
  close(): Promise<void>;
}

export function startMockJira(options?: MockJiraOptions): Promise<MockJiraHandle>;
