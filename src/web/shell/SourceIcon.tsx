import { CalendarDays, FileText, GitCommitHorizontal, GitPullRequest, PenLine, Table2 } from 'lucide-react';
import type { ProviderIconKey, SourceType } from '../../contracts.js';
import { ProviderIcon } from '../ProviderIcons.js';
import { cn } from '../components/ui/utils.js';

const PROVIDER_SOURCES = new Set<string>(['claude-code', 'codex', 'opencode', 'github-copilot', 'pi', 'cursor', 'gemini-cli', 'aider', 'zed']);

export function SourceIcon({ type, className, size = 15 }: { type: SourceType | string | undefined; className?: string; size?: number }) {
  if (type && PROVIDER_SOURCES.has(type)) {
    return <span className={cn('inline-flex shrink-0 items-center justify-center', className)}><ProviderIcon providerId={type as ProviderIconKey} size={size} /></span>;
  }
  const style = { width: size, height: size };
  const common = cn('shrink-0 text-muted-foreground', className);
  if (type === 'calendar-csv' || type === 'calendar-ics') return <CalendarDays className={common} style={style} aria-hidden="true" />;
  if (type === 'activity-csv') return <Table2 className={common} style={style} aria-hidden="true" />;
  if (type === 'forge') return <GitPullRequest className={common} style={style} aria-hidden="true" />;
  if (type === 'git') return <GitCommitHorizontal className={common} style={style} aria-hidden="true" />;
  if (type === 'manual') return <PenLine className={common} style={style} aria-hidden="true" />;
  return <FileText className={common} style={style} aria-hidden="true" />;
}
