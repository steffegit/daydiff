import { Check } from 'lucide-react';
import { useI18n, type TranslationKey } from '../i18n.js';
import { cn } from './ui/utils.js';

export type FlowStep = 'day' | 'evidence' | 'review' | 'output';

interface Props {
  active: FlowStep;
  selectedCount: number;
  includedCount: number;
  onStep: (step: FlowStep) => void;
}

const STEPS: Array<{ id: FlowStep; label: TranslationKey; hint: TranslationKey }> = [
  { id: 'day', label: 'steps.day', hint: 'steps.dayHint' },
  { id: 'evidence', label: 'steps.evidence', hint: 'steps.evidenceHint' },
  { id: 'review', label: 'steps.review', hint: 'steps.reviewHint' },
  { id: 'output', label: 'steps.output', hint: 'steps.outputHint' },
];

export function FlowSteps({ active, selectedCount, includedCount, onStep }: Props) {
  const { t } = useI18n();
  const activeIndex = STEPS.findIndex((step) => step.id === active);
  return (
    <nav aria-label={t('steps.aria')} className="flow-steps rounded-xl border border-border bg-card p-1.5">
      <ol className="grid grid-cols-4 gap-1 sm:flex sm:items-stretch">
        {STEPS.map((step, index) => {
          const done = index < activeIndex;
          const current = index === activeIndex;
          const count = step.id === 'evidence' ? selectedCount : step.id === 'review' ? includedCount : null;
          return (
            <li key={step.id} className="flex min-w-0 flex-1 items-center">
              <button
                type="button"
                onClick={() => onStep(step.id)}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'flex w-full min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-center transition-colors sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left',
                  current ? 'bg-brand-soft text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full border text-[12.5px] font-semibold tabular-nums transition-colors sm:size-7 sm:text-[13px]',
                    current && 'border-brand bg-brand text-white',
                    done && 'border-brand/50 bg-brand-soft text-brand',
                    !current && !done && 'border-border bg-muted text-muted-foreground',
                  )}
                >
                  {done ? <Check className="size-3.5 sm:size-4" strokeWidth={2.5} /> : index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-col items-center gap-0.5 text-[11.5px] font-semibold leading-tight sm:flex-row sm:items-center sm:gap-1.5 sm:text-[14px]">
                    <span className="whitespace-nowrap sm:truncate">{t(step.label)}</span>
                    {count !== null && (
                      <span className="hidden rounded-full bg-muted px-1.5 text-[11.5px] font-medium tabular-nums text-muted-foreground sm:inline-flex">{count}</span>
                    )}
                  </span>
                  <span className="hidden truncate text-[12px] leading-snug text-muted-foreground lg:block">{t(step.hint)}</span>
                </span>
              </button>
              {index < STEPS.length - 1 && <span className="mx-0.5 hidden h-px w-4 shrink-0 bg-border sm:block" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
