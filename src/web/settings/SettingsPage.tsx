import { ChevronLeft } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { getSettingsSections } from './registry.js';
import type { SettingsSectionProps } from './types.js';

interface Props extends Omit<SettingsSectionProps, 'onClose' | 'onNavigateSection'> {
  initialSection?: string;
  onClose: () => void;
}

/** Settings replace the whole window, like a preferences pane: section list on the left, one section at a time. */
export function SettingsPage({ initialSection, onClose, ...context }: Props) {
  const { t } = useI18n();
  const sections = getSettingsSections().filter((item) => item.requires !== 'finance' || context.settings.preferences.financeEnabled);
  const [section, setSection] = useState(initialSection ?? sections[0]?.id ?? 'general');
  const navRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (initialSection) setSection(initialSection); }, [initialSection]);
  useEffect(() => { navRef.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus(); }, []);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [section]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Leave Escape to open menus, popovers and dialogs first.
      if (document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <Tabs
      value={section}
      onValueChange={setSection}
      orientation="vertical"
      className="settings-page flex h-full min-h-0 flex-col bg-background text-foreground md:flex-row"
      role="region"
      aria-label={t('settings.title')}
    >
      <aside className="flex shrink-0 flex-col border-b border-border bg-sidebar md:w-[248px] md:border-b-0 md:border-r">
        <div className="app-drag hidden h-[52px] shrink-0 md:block" />
        <div className="flex items-center gap-2 px-2 pt-2 md:pt-0">
          <button
            type="button"
            onClick={onClose}
            className="settings-back flex h-[30px] items-center gap-2 rounded-md px-2 text-muted-foreground hover:bg-accent hover:text-foreground md:w-full"
          >
            <ChevronLeft className="size-4" />
            <span className="flex-1 text-left">{t('settings.back')}</span>
            <kbd className="hidden font-sans text-[11px] text-faint md:inline">Esc</kbd>
          </button>
        </div>
        <TabsList
          ref={navRef}
          className="settings-nav flex w-full flex-row justify-start gap-0.5 overflow-x-auto rounded-none bg-transparent p-2 md:flex-1 md:flex-col md:items-stretch md:overflow-y-auto md:pt-1"
          aria-label={t('settings.navAria')}
        >
          {sections.map((item, index) => {
            const showGroup = item.group !== sections[index - 1]?.group;
            return (
              <Fragment key={item.id}>
                {showGroup && (
                  <div className="hidden px-2 pb-1 pt-3.5 text-[12px] text-faint md:block">
                    {t(`settings.group.${item.group}` as 'settings.group.workspace')}
                  </div>
                )}
                <TabsTrigger
                  value={item.id}
                  className={cn(
                    'settings-tab h-[30px] shrink-0 justify-start gap-2.5 rounded-md px-2 py-0 text-[13px] font-normal text-muted-foreground hover:bg-accent hover:text-foreground data-[state=active]:bg-accent data-[state=active]:text-foreground data-[state=active]:shadow-none md:w-full',
                  )}
                >
                  <item.icon className="size-4 shrink-0" />
                  <span>{t(item.labelKey)}</span>
                </TabsTrigger>
              </Fragment>
            );
          })}
        </TabsList>
      </aside>
      <div ref={scrollRef} className="settings-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="app-drag hidden h-[52px] md:block" />
        <div className="mx-auto w-full max-w-[760px] px-5 pb-16 pt-6 md:px-8 md:pt-8">
          {sections.map((item) => (
            <TabsContent key={item.id} value={item.id} className="settings-content mt-0">
              <item.component {...context} onClose={onClose} onNavigateSection={setSection} />
            </TabsContent>
          ))}
        </div>
      </div>
    </Tabs>
  );
}
