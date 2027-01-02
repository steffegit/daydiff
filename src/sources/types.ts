import type { ActivityStatus, EvidencePart, SourceCoverage, SourceType } from '../contracts.js';

export interface ImportedRecord {
  nativeId: string;
  timestamp: string;
  endTimestamp?: string | null;
  actor?: string | null;
  locator: string;
  title: string;
  excerpt: string;
  evidenceType: string;
  project?: string | null;
  issue?: string | null;
  parts?: EvidencePart[];
  minutes?: number;
  attendance?: boolean;
  status?: ActivityStatus;
  client?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ReadResult {
  records: ImportedRecord[];
  coverage: SourceCoverage;
  nextCursor: string | null;
}

export interface AdapterContext {
  timezone: string;
  cursor?: string | null;
  /** The user's own email, when set: calendar readers use it to find the user's reply to an invitation. */
  selfEmail?: string | null;
}

export interface SourceAdapter {
  readonly type: SourceType;
  readonly parserVersion: string;
  detect(locator: string): boolean;
  preview(locator: string, context: AdapterContext): { available: boolean; summary: string; wouldAccess: string[] };
  readSince(locator: string, context: AdapterContext): ReadResult;
  resolveEvidence(locator: string, nativeId: string, context: AdapterContext): ImportedRecord | null;
  health(locator: string): { available: boolean; error: string | null };
  /** Sessions changed since the given time, for the first-run screen. Defaults to counting recent files. */
  countRecent?(locator: string, sinceMs: number): number;
}
