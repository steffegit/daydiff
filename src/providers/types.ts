import type {
  ProviderIconKey, ProviderId, ProviderReaderInfo, ProviderStatus, SourceCoverage, SourceType,
} from '../contracts.js';

export interface ProviderPathContext {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}

export interface ProviderCandidateDefinition {
  id: string;
  label: string;
  path: string;
  kind: 'directory' | 'file' | 'location';
}

export interface ProviderDefinition {
  id: ProviderId;
  label: string;
  brandIconKey: ProviderIconKey;
  description: string;
  cloudChatsAccessible: false;
  reader: ProviderReaderInfo;
  candidates(context: ProviderPathContext): ProviderCandidateDefinition[];
}

export interface ProviderSourceRecord {
  id: string;
  type: SourceType;
  locator: string;
  parserVersion: string;
  enabled: boolean;
  hidden: boolean;
  coverage: SourceCoverage;
  lastError: string | null;
}

export interface ProviderStatusInput {
  context: ProviderPathContext;
  authorizedRoots: string[];
  preferences: Array<{
    profileId: string;
    providerId: ProviderId;
    enabled: boolean;
    consented: boolean;
    locator: string | null;
    updatedAt: string;
  }>;
  sources: ProviderSourceRecord[];
  profileId?: string | null;
}

export type { ProviderStatus };
