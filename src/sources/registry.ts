import type { SourceType } from '../contracts.js';
import { claudeCodeAdapter, codexAdapter } from './agents.js';
import { copilotCliAdapter, openCodeAdapter, piAdapter } from './agentProviders.js';
import { gitAdapter } from './git.js';
import { activityCsvAdapter, calendarCsvAdapter } from './tabular.js';
import { textAdapter } from './text.js';
import type { SourceAdapter } from './types.js';

const adapters: Partial<Record<SourceType, SourceAdapter>> = {
  text: textAdapter,
  'activity-csv': activityCsvAdapter,
  'calendar-csv': calendarCsvAdapter,
  'claude-code': claudeCodeAdapter,
  codex: codexAdapter,
  opencode: openCodeAdapter,
  'github-copilot': copilotCliAdapter,
  pi: piAdapter,
  git: gitAdapter,
};

export function getAdapter(type: SourceType): SourceAdapter {
  const adapter = adapters[type];
  if (!adapter) throw new Error(`Source type ${type} is created through manual review, not a file adapter`);
  return adapter;
}

export function supportedSourceTypes(): SourceType[] {
  return Object.keys(adapters) as SourceType[];
}
