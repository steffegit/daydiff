import { Bot, CheckCircle2, FileText, Info, User } from 'lucide-react';
import type { Evidence, ProviderIconKey, ReviewState } from '../contracts.js';
import { Badge } from './components/ui/badge.js';
import { Button } from './components/ui/button.js';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog.js';
import { Disclosure } from './components/ui/disclosure.js';
import { cn } from './components/ui/utils.js';
import { useI18n } from './i18n.js';
import { ProviderIcon } from './ProviderIcons.js';
import { formatLocal } from './time.js';

export type InspectState = { excerpt: string; locator: string } | 'loading' | 'error';

interface Props {
  evidence: Evidence;
  state: ReviewState;
  sourceLabel: string;
  sourceType?: string;
  checked: boolean;
  pinned: boolean;
  busy: boolean;
  allowedParts?: string[];
  inspectState?: InspectState;
  onTogglePart: (evidence: Evidence, partId: string, checked: boolean) => void;
  onToggleEvidence: (evidenceId: string, checked: boolean) => void;
  onInspect: (evidenceId: string) => void;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
}

const AGENT_PROVIDER_IDS: ProviderIconKey[] = ['claude-code', 'codex', 'opencode', 'github-copilot', 'pi', 'cursor', 'gemini-cli', 'aider', 'zed'];

function providerIconForSource(sourceType: string | undefined): ProviderIconKey | null {
  if (!sourceType) return null;
  return AGENT_PROVIDER_IDS.includes(sourceType as ProviderIconKey) ? sourceType as ProviderIconKey : null;
}

export function SnippetChatDialog({
  evidence, state, sourceLabel, sourceType, checked, pinned, busy, allowedParts, inspectState,
  onTogglePart, onToggleEvidence, onInspect, onClose, returnFocusTo,
}: Props) {
  const { t, locale } = useI18n();
  const parts = evidence.metadata.parts ?? [];
  const includedCount = parts.length === 0
    ? (checked ? 1 : 0)
    : parts.filter((part) => checked && (allowedParts === undefined || allowedParts.includes(part.id))).length;
  const providerIcon = providerIconForSource(sourceType);
  const roleLabel = (actor: string): string => {
    if (actor === 'human') return t('threads.you');
    if (actor === 'agent') return t('threads.agent');
    if (actor === 'system') return t('threads.system');
    return sourceLabel;
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="snippet-chat-dialog flex max-h-[min(760px,calc(100dvh-2rem))] w-[min(760px,calc(100vw-1.5rem))] flex-col gap-0 overflow-hidden p-0"
        closeLabel={t('threads.closeConversation')}
        onCloseAutoFocus={(event) => { event.preventDefault(); returnFocusTo?.focus(); }}
      >
        <header className="shrink-0 border-b border-border py-4 pl-5 pr-14 sm:pl-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{sourceLabel}</Badge>
            {evidence.project && <Badge variant="outline">{evidence.project}</Badge>}
            {evidence.issue && <Badge variant="brand" className="issue-chip font-mono text-[12px]">{evidence.issue}</Badge>}
            <time className="ml-auto text-[12.5px] tabular-nums text-muted-foreground" dateTime={evidence.timestamp}>
              {formatLocal(evidence.timestamp, state.profile.timezone, locale)}
            </time>
          </div>
          <DialogTitle className="mt-2 text-[15px] leading-snug">{evidence.title}</DialogTitle>
          <DialogDescription className="mt-1.5 text-[13.5px]">{t('threads.chatSubtitle')}</DialogDescription>
          <p className="mt-2 text-[12.5px] font-medium text-muted-foreground">
            {t('threads.includedSummary', { included: includedCount, total: parts.length || 1 })}
          </p>
        </header>

        <div
          className="snippet-chat-scroll min-h-0 flex-1 space-y-4 overflow-y-auto bg-muted/20 px-4 py-5 sm:px-6"
          role="log"
          aria-label={t('threads.conversationAria')}
        >
          {parts.length === 0 && (
            <div className="snippet-row flex justify-start" data-actor="source">
              <div className="flex max-w-[88%] items-start gap-2.5">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
                  {providerIcon ? <ProviderIcon providerId={providerIcon} size={16} /> : <FileText className="size-4" />}
                </span>
                <div className="min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                    <strong className="font-medium text-secondary-foreground">{sourceLabel}</strong>
                    <time dateTime={evidence.timestamp}>{formatLocal(evidence.timestamp, state.profile.timezone, locale)}</time>
                  </div>
                  <button
                    type="button"
                    className={cn(
                      'snippet block w-full cursor-pointer whitespace-pre-wrap rounded-2xl rounded-tl-sm border px-4 py-3 text-left text-[14px] leading-relaxed transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      checked
                        ? 'border-brand-border bg-brand-soft text-foreground shadow-sm hover:brightness-105'
                        : 'border-border/70 bg-muted/30 text-muted-foreground opacity-55 shadow-none hover:opacity-80',
                    )}
                    aria-pressed={checked}
                    aria-label={`${sourceLabel} · ${formatLocal(evidence.timestamp, state.profile.timezone, locale)} · ${checked ? t('threads.snippetIncluded') : t('threads.snippetExcluded')}`}
                    title={checked ? t('threads.snippetIncluded') : t('threads.snippetExcluded')}
                    disabled={pinned || busy}
                    onClick={() => onToggleEvidence(evidence.id, !checked)}
                  >
                    {evidence.excerpt}
                  </button>
                </div>
              </div>
            </div>
          )}

          {parts.map((part) => {
            const isUser = part.actor === 'human';
            const isSystem = part.actor === 'system' || part.actor === 'unknown';
            const partChecked = allowedParts === undefined ? true : allowedParts.includes(part.id);
            const included = checked && partChecked;
            const actorLabel = roleLabel(part.actor);

            if (isSystem) {
              return (
                <div key={part.id} className="snippet-row flex justify-center" data-actor={part.actor}>
                  <div className="flex max-w-[92%] items-start gap-2.5 rounded-xl border border-border bg-card/80 px-3.5 py-2.5 text-[13px] text-muted-foreground">
                    <Info className="mt-0.5 size-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="snippet-meta mb-1 flex flex-wrap items-center gap-2 text-[11.5px] font-medium uppercase tracking-wide">
                        <span>{actorLabel}</span>
                        <time dateTime={part.timestamp} className="normal-case tracking-normal">{formatLocal(part.timestamp, state.profile.timezone, locale)}</time>
                      </div>
                      <button
                        type="button"
                        className={cn(
                          'snippet block w-full cursor-pointer whitespace-pre-wrap rounded-lg border px-2.5 py-1.5 text-left text-[13.5px] leading-relaxed transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          included
                            ? 'border-brand-border bg-brand-soft text-foreground'
                            : 'border-border/70 bg-muted/30 text-muted-foreground opacity-55',
                        )}
                        aria-pressed={included}
                        aria-label={`${actorLabel} · ${formatLocal(part.timestamp, state.profile.timezone, locale)} · ${included ? t('threads.snippetIncluded') : t('threads.snippetExcluded')}`}
                        title={included ? t('threads.snippetIncluded') : t('threads.snippetExcluded')}
                        disabled={pinned || busy}
                        onClick={() => onTogglePart(evidence, part.id, !included)}
                      >
                        {part.text}
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={part.id}
                className={cn('snippet-row flex', isUser ? 'justify-end' : 'justify-start')}
                data-actor={part.actor}
              >
                <div className={cn('flex max-w-[88%] items-start gap-2.5', isUser && 'flex-row-reverse')}>
                  <span className={cn(
                    'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border',
                    isUser ? 'border-brand-border bg-brand-soft text-brand' : 'border-border bg-card text-muted-foreground',
                  )} aria-hidden="true">
                    {isUser ? <User className="size-4" /> : providerIcon ? <ProviderIcon providerId={providerIcon} size={16} /> : <Bot className="size-4" />}
                  </span>
                  <div className={cn('min-w-0', isUser && 'flex flex-col items-end')}>
                    <div className={cn(
                      'mb-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground',
                      isUser && 'justify-end',
                    )}>
                      <strong className="font-medium text-secondary-foreground">{actorLabel}</strong>
                      <time dateTime={part.timestamp} className="tabular-nums">{formatLocal(part.timestamp, state.profile.timezone, locale)}</time>
                    </div>
                    <button
                      type="button"
                      className={cn(
                        'snippet block w-full cursor-pointer whitespace-pre-wrap rounded-2xl border px-4 py-3 text-left text-[14px] leading-relaxed transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isUser ? 'rounded-tr-sm' : 'rounded-tl-sm',
                        included
                          ? 'border-brand-border bg-brand-soft text-foreground shadow-sm hover:brightness-105'
                          : 'border-border/70 bg-muted/30 text-muted-foreground opacity-55 shadow-none hover:opacity-80',
                      )}
                      aria-pressed={included}
                      aria-label={`${actorLabel} · ${formatLocal(part.timestamp, state.profile.timezone, locale)} · ${included ? t('threads.snippetIncluded') : t('threads.snippetExcluded')}`}
                      title={included ? t('threads.snippetIncluded') : t('threads.snippetExcluded')}
                      disabled={pinned || busy}
                      onClick={() => onTogglePart(evidence, part.id, !included)}
                    >
                      {part.text}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {inspectState === 'loading' && (
            <p className="text-center text-[13px] text-muted-foreground">{t('threads.readingOriginal')}</p>
          )}
          {inspectState === 'error' && (
            <p className="error-inline text-center text-[13px] text-destructive">{t('threads.originalUnavailable')}</p>
          )}
          {inspectState && inspectState !== 'loading' && inspectState !== 'error' && (
            <div className="source-read mx-auto max-w-[92%] rounded-xl border border-border bg-card p-4">
              <strong className="flex items-center gap-2 text-[13px] font-semibold">
                <CheckCircle2 className="size-4 text-success" />
                {t('threads.originalPreview')}
              </strong>
              <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-relaxed text-muted-foreground">{inspectState.excerpt}</p>
            </div>
          )}

          <Disclosure title={t('threads.technical')} className="bg-card/70" summaryClassName="px-3 py-2 text-[13px]">
            <p className="native-ref break-all font-mono text-[12px] text-muted-foreground">
              {t('threads.nativeRef')} <code>{evidence.locator}</code>
            </p>
          </Disclosure>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-4 py-3 sm:px-6">
          <Button
            variant="outline"
            size="sm"
            disabled={inspectState === 'loading'}
            onClick={() => onInspect(evidence.id)}
          >
            <CheckCircle2 />
            {t('threads.checkSource')}
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>{t('common.close')}</Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
