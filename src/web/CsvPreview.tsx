import { Maximize2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from './components/ui/button.js';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog.js';
import { Tabs, TabsList, TabsTrigger } from './components/ui/tabs.js';
import { cn } from './components/ui/utils.js';
import { columnLabel, numericColumns, parseCsv } from './csv.js';
import { useI18n } from './i18n.js';

type View = 'table' | 'raw';

function CsvTable({ rows, label, wide }: { rows: string[][]; label: string; wide?: boolean }) {
  const [header = [], ...body] = rows;
  const numeric = useMemo(() => numericColumns(rows), [rows]);
  return (
    <table className={cn('csv-table w-max min-w-full border-separate border-spacing-0 text-left', wide ? 'text-[12.5px]' : 'text-[12px]')} aria-label={label}>
      <thead>
        <tr>
          {header.map((name, column) => (
            <th
              key={`${name}-${column}`}
              scope="col"
              title={name}
              className={cn(
                'sticky top-0 z-10 whitespace-nowrap border-b border-border bg-sidebar px-2.5 py-1.5 font-medium text-muted-foreground',
                wide && 'bg-popover',
                numeric.has(column) && 'text-right',
              )}
            >
              {columnLabel(name)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((cells, row) => (
          <tr key={row} className="hover:bg-accent/50">
            {header.map((_, column) => {
              const value = cells[column] ?? '';
              return (
                <td
                  key={column}
                  title={wide ? undefined : value}
                  className={cn(
                    'border-b border-border px-2.5 py-1.5 align-top text-foreground',
                    wide ? 'max-w-[340px] whitespace-normal break-words leading-relaxed' : 'max-w-[220px] truncate',
                    numeric.has(column) && 'text-right tabular-nums',
                    value === '' && 'text-faint',
                  )}
                >
                  {value === '' ? '—' : value}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** CSV output as a table (default) or the raw file, with a full-width view for wide exports. */
export function CsvPreview({ content, title }: { content: string; title: string }) {
  const { t } = useI18n();
  const [view, setView] = useState<View>('table');
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => parseCsv(content), [content]);
  const records = Math.max(0, rows.length - 1);
  const columns = rows[0]?.length ?? 0;
  const summary = `${t(records === 1 ? 'output.csvRowsOne' : 'output.csvRowsMany', { count: records })}, ${t(columns === 1 ? 'output.csvColumnsOne' : 'output.csvColumnsMany', { count: columns })}`;

  return (
    <div className="csv-preview">
      <div className="mb-2 flex items-center gap-2">
        <Tabs value={view} onValueChange={(value) => setView(value as View)}>
          <TabsList aria-label={t('output.csvView')}>
            <TabsTrigger value="table">{t('output.csvTable')}</TabsTrigger>
            <TabsTrigger value="raw">{t('output.csvRaw')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <span className="csv-summary min-w-0 flex-1 truncate text-[12px] text-faint tabular">{summary}</span>
        <Button variant="ghost" size="sm" className="-mr-2 text-muted-foreground" disabled={rows.length === 0} onClick={() => setExpanded(true)}>
          <Maximize2 />
          {t('output.csvExpand')}
        </Button>
      </div>

      {view === 'table' ? (
        rows.length === 0
          ? <p className="text-[12.5px] text-muted-foreground">{t('output.csvEmpty')}</p>
          : (
            <div className="csv-scroll max-h-[60vh] overflow-auto rounded-md border border-border" tabIndex={0} role="region" aria-label={t('output.previewAria')}>
              <CsvTable rows={rows} label={t('output.csvTableAria')} />
            </div>
          )
      ) : (
        <pre className="report-preview csv-raw overflow-x-auto whitespace-pre rounded-md border border-border p-2.5 font-mono text-[11.5px]" tabIndex={0} aria-label={t('output.previewAria')}>{content}</pre>
      )}

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="w-[min(1280px,calc(100vw-2rem))] p-0" closeLabel={t('common.close')}>
          <header className="shrink-0 border-b border-border py-3.5 pl-5 pr-14">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="mt-0.5">{summary}</DialogDescription>
          </header>
          <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="region" aria-label={t('output.csvTableAria')}>
            <CsvTable rows={rows} label={t('output.csvTableAria')} wide />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
