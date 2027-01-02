import * as DialogPrimitive from '@radix-ui/react-dialog';
import { CalendarDays, Check, CornerDownLeft, Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DaySummary } from '../../contracts.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { formatCompactDuration, formatFullDateLabel } from '../time.js';
import { parseQuickAdd, type QuickAdd } from './quickAdd.js';

export interface PaletteAction {
  id: string;
  label: string;
  icon: ReactNode;
  hint?: string;
  run: () => void;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: PaletteAction[];
  days: DaySummary[];
  onSelectDate: (date: string) => void;
  /** Adds offline work to the open day from a line like "1h30 APP-42 review with Ana". */
  onQuickAdd?: (entry: QuickAdd) => void;
  /** The open day, for the quick add label. */
  date?: string;
}

interface Item { id: string; label: string; icon: ReactNode; hint?: string; group: 'add' | 'actions' | 'days'; run: () => void }

export function CommandPalette({ open, onOpenChange, actions, days, onSelectDate, onQuickAdd, date }: Props) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setQuery(''); setActive(0); } }, [open]);

  const items = useMemo<Item[]>(() => {
    const needle = query.trim().toLowerCase();
    const actionItems: Item[] = actions
      .filter((action) => !needle || action.label.toLowerCase().includes(needle))
      .map((action) => ({ ...action, group: 'actions' }));
    const dayItems: Item[] = [...days]
      .filter((day) => day.evidenceCount > 0 || day.confirmedSeconds > 0 || day.workingDay)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((day) => ({
        id: `day-${day.date}`,
        label: formatFullDateLabel(day.date, locale),
        icon: day.reviewed ? <Check className="size-3.5 text-faint" /> : <CalendarDays className="size-3.5 text-faint" />,
        hint: day.confirmedSeconds > 0 ? formatCompactDuration(day.confirmedSeconds) : undefined,
        group: 'days' as const,
        run: () => onSelectDate(day.date),
      }))
      .filter((item) => !needle || item.label.toLowerCase().includes(needle) || item.id.includes(needle))
      .slice(0, needle ? 30 : 8);
    const quick = onQuickAdd ? parseQuickAdd(query) : null;
    const addItems: Item[] = quick && onQuickAdd ? [{
      id: 'quick-add', group: 'add', icon: <Plus className="size-3.5" />,
      label: quick.issue && quick.title !== quick.issue ? t('palette.quickAddIssue', { title: quick.title, issue: quick.issue }) : t('palette.quickAdd', { title: quick.title }),
      hint: `${formatCompactDuration(quick.seconds)}${date ? ` · ${formatFullDateLabel(date, locale)}` : ''}`,
      run: () => onQuickAdd(quick),
    }] : [];
    return [...addItems, ...actionItems, ...dayItems];
  }, [actions, days, query, locale, onSelectDate, onQuickAdd, date, t]);

  useEffect(() => { setActive((current) => Math.min(current, Math.max(0, items.length - 1))); }, [items.length]);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const choose = (item: Item | undefined): void => {
    if (!item) return;
    onOpenChange(false);
    item.run();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((current) => (current + 1) % Math.max(1, items.length)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((current) => (current - 1 + items.length) % Math.max(1, items.length)); }
    else if (event.key === 'Enter') { event.preventDefault(); choose(items[active]); }
  };

  let lastGroup: Item['group'] | null = null;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dd-overlay fixed inset-0 z-[100] bg-overlay" />
        <DialogPrimitive.Content
          className="command-palette dd-pop fixed left-1/2 top-[14vh] z-[101] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-pop"
          onKeyDown={onKeyDown}
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="visually-hidden">{t('palette.title')}</DialogPrimitive.Title>
          <div className="flex h-11 items-center gap-2.5 border-b border-border px-3.5">
            <Search className="size-4 text-faint" />
            <input
              autoFocus
              value={query}
              onChange={(event) => { setQuery(event.target.value); setActive(0); }}
              placeholder={t('palette.placeholder')}
              aria-label={t('palette.placeholder')}
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
              className="h-full flex-1 bg-transparent text-[14px] placeholder:text-faint focus:outline-none"
            />
          </div>
          <div ref={listRef} id="palette-list" role="listbox" className="max-h-[340px] overflow-y-auto p-1.5">
            {items.length === 0 && <p className="px-2.5 py-6 text-center text-[12.5px] text-faint">{t('palette.empty')}</p>}
            {items.map((item, index) => {
              const header = item.group !== lastGroup ? (item.group === 'add' ? t('palette.add') : item.group === 'actions' ? t('palette.actions') : t('palette.days')) : null;
              lastGroup = item.group;
              return (
                <div key={item.id}>
                  {header && <div className="px-2.5 pb-1 pt-2 text-[11.5px] text-faint">{header}</div>}
                  <div
                    id={`palette-${item.id}`}
                    role="option"
                    aria-selected={index === active}
                    data-index={index}
                    onMouseMove={() => setActive(index)}
                    onClick={() => choose(item)}
                    className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px]', index === active && 'bg-accent')}
                  >
                    <span className="flex w-4 justify-center text-muted-foreground [&_svg]:size-3.5">{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.hint && <span className="text-[12px] text-faint tabular">{item.hint}</span>}
                    {index === active && <CornerDownLeft className="size-3.5 text-faint" />}
                  </div>
                </div>
              );
            })}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
