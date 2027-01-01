import { Fragment, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { getSettingsSections } from './registry.js';
import type { SettingsSectionProps } from './types.js';

interface Props extends Omit<SettingsSectionProps, 'onClose' | 'onNavigateSection'> {
  open: boolean;
  initialSection?: string;
  returnFocusTo?: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
}

export function SettingsDialog({ open, onOpenChange, initialSection, returnFocusTo, ...context }: Props) {
  const { t } = useI18n();
  const sections = getSettingsSections();
  const [section, setSection] = useState(initialSection ?? sections[0]?.id ?? 'general');

  useEffect(() => {
    if (open && initialSection) setSection(initialSection);
  }, [open, initialSection]);

  const restoreFocusRef = useRef<HTMLElement | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="settings-dialog" closeLabel={t('common.close')} onOpenAutoFocus={() => { restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }} onCloseAutoFocus={(event) => { event.preventDefault(); (returnFocusTo ?? restoreFocusRef.current)?.focus(); }}>
        <div className="border-b border-border px-5 py-5 pr-14 sm:px-6">
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogDescription className="mt-1">{t('settings.subtitle')}</DialogDescription>
        </div>
        <Tabs value={section} onValueChange={setSection} orientation="vertical" className="flex min-h-0 flex-1 flex-col md:flex-row">
          <TabsList
            className="settings-nav flex w-full shrink-0 flex-row justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-muted/30 p-2 md:w-[236px] md:flex-col md:items-stretch md:overflow-y-auto md:border-b-0 md:border-r md:p-3"
            aria-label={t('settings.navAria')}
          >
            {sections.map((item, index) => {
              const showGroup = item.group !== sections[index - 1]?.group;
              return (
                <Fragment key={item.id}>
                  {showGroup && (
                    <div className="hidden px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground first:pt-0 md:block">
                      {t(`settings.group.${item.group}` as 'settings.group.workspace')}
                    </div>
                  )}
                  <TabsTrigger
                    value={item.id}
                    className={cn(
                      'settings-tab shrink-0 justify-start gap-2.5 px-3 py-2.5 text-[14px] md:w-full',
                      section === item.id && 'bg-card text-foreground shadow-sm',
                    )}
                  >
                    <item.icon className="size-4 shrink-0" />
                    <span>{t(item.labelKey)}</span>
                  </TabsTrigger>
                </Fragment>
              );
            })}
          </TabsList>
          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
            {sections.map((item) => (
              <TabsContent key={item.id} value={item.id} className="settings-content mt-0">
                <item.component {...context} onClose={() => onOpenChange(false)} onNavigateSection={setSection} />
              </TabsContent>
            ))}
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
