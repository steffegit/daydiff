import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type {
  GlobalSettings,
  GlobalSettingsPatch,
  Locale,
  ReviewState,
  ThemePreference,
} from '../../contracts.js';
import { useI18n } from '../i18n.js';
import { CloseIcon, GearIcon, SearchIcon } from '../Icons.js';
import { AdvancedSection } from './AdvancedSection.js';
import { ClientsProjectsSection } from './ClientsProjectsSection.js';
import { GeneralSection } from './GeneralSection.js';
import { JiraSection } from './JiraSection.js';
import { PolicySection } from './PolicySection.js';
import { ProvidersSection } from './ProvidersSection.js';
import { RetentionStorageSection } from './RetentionStorageSection.js';
import { SourcesSection } from './SourcesSection.js';
import { resolveSettingsSlot, type SettingsSlots } from './slots.js';
import {
  filterSettingsSections,
  nextSettingsSectionId,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  type SettingsSectionId,
} from './settingsLogic.js';
import type { SettingsSectionProps } from './types.js';
import './settings.css';

const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export interface SettingsDialogProps {
  state: ReviewState;
  settings: GlobalSettings;
  theme: ThemePreference;
  slots?: SettingsSlots;
  onClose: () => void;
  onSettingsChange: (patch: GlobalSettingsPatch) => Promise<GlobalSettings>;
  onLocaleChange: (locale: Locale) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onTimezoneChange: (timezone: string) => Promise<void>;
  onChanged: () => Promise<void>;
  onPurged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

export function SettingsDialog({
  state, settings, theme, slots, onClose, onSettingsChange, onLocaleChange, onThemeChange,
  onTimezoneChange, onChanged, onPurged, onError, onToast,
}: SettingsDialogProps) {
  const { t } = useI18n();
  const [section, setSection] = useState<SettingsSectionId>('general');
  const [query, setQuery] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const navRefs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({});
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  const filteredSections = useMemo(() => filterSettingsSections(query, t), [query, t]);
  const activeSection = SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_FALLBACK;

  useEffect(() => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (saveState !== 'saved') return undefined;
    savedTimerRef.current = window.setTimeout(() => setSaveState('idle'), 2200);
    return () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    };
  }, [saveState]);

  const updateSettings = useCallback(async (patch: GlobalSettingsPatch): Promise<GlobalSettings> => {
    setSaveState('saving');
    try {
      const next = await onSettingsChange(patch);
      setSaveState('saved');
      return next;
    } catch (error) {
      setSaveState('idle');
      throw error;
    }
  }, [onSettingsChange]);

  const handleQueryChange = (nextQuery: string): void => {
    setQuery(nextQuery);
    const results = filterSettingsSections(nextQuery, t);
    if (results.length > 0 && !results.some((item) => item.id === section)) {
      setSection(results[0]!.id);
    }
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((element) => !element.closest('[hidden]') && element.getAttribute('aria-hidden') !== 'true');
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    const inside = active instanceof Node && dialog.contains(active);
    if (event.shiftKey) {
      if (!inside || active === first) { event.preventDefault(); last.focus(); }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleNavKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('[data-settings-nav-item]')) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const focusedId = target.dataset.settingsSection as SettingsSectionId | undefined;
    const nextId = nextSettingsSectionId(focusedId ?? section, event.key, filteredSections);
    if (!nextId) return;
    event.preventDefault();
    setSection(nextId);
    navRefs.current[nextId]?.focus();
  };

  const sectionProps: SettingsSectionProps = {
    state, settings, theme, updateSettings, onLocaleChange, onThemeChange, onTimezoneChange,
    onChanged, onPurged, onOpenManualImport: () => setSection('sources'), onClose, onError, onToast,
  };

  const renderSection = () => {
    switch (section) {
      case 'general':
        return <GeneralSection {...sectionProps} />;
      case 'providers':
        return <ProvidersSection {...sectionProps} Slot={resolveSettingsSlot('providers', slots)} />;
      case 'clients':
        return <ClientsProjectsSection {...sectionProps} Slot={resolveSettingsSlot('clientsAndProjects', slots)} />;
      case 'sources':
        return <SourcesSection {...sectionProps} />;
      case 'policy':
        return <PolicySection {...sectionProps} />;
      case 'jira':
        return <JiraSection {...sectionProps} />;
      case 'retention':
        return <RetentionStorageSection {...sectionProps} />;
      case 'advanced':
        return <AdvancedSection {...sectionProps} />;
    }
  };

  return (
    <div
      className="settings-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        className="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={handleDialogKeyDown}
      >
        <aside className="settings-sidebar">
          <header className="settings-sidebar-head">
            <div className="settings-brand">
              <span className="settings-brand-icon" aria-hidden="true"><GearIcon /></span>
              <div>
                <h2 id="settings-title">{t('settings.title')}</h2>
                <p>{t('settings.subtitle')}</p>
              </div>
            </div>
          </header>

          <div className="settings-search">
            <SearchIcon aria-hidden="true" />
            <input
              type="search"
              aria-label={t('settings.searchLabel')}
              placeholder={t('settings.searchPlaceholder')}
              value={query}
              onChange={(event) => handleQueryChange(event.target.value)}
            />
            {query && (
              <button
                type="button"
                className="settings-search-clear"
                aria-label={t('settings.searchClear')}
                onClick={() => setQuery('')}
              >
                <CloseIcon />
              </button>
            )}
          </div>

          <nav className="settings-nav" aria-label={t('settings.sectionsAria')} onKeyDown={handleNavKeyDown}>
            {filteredSections.length === 0 && (
              <p className="settings-nav-empty" role="status">{t('settings.searchEmpty', { query })}</p>
            )}
            {SETTINGS_GROUPS.map((group) => {
              const items = filteredSections.filter((item) => item.group === group.id);
              if (items.length === 0) return null;
              return (
                <div className="settings-nav-group" key={group.id}>
                  <p className="settings-nav-group-label">{t(group.labelKey)}</p>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-settings-nav-item={item.id}
                      data-settings-section={item.id}
                      ref={(node) => { navRefs.current[item.id] = node; }}
                      className={`settings-nav-item ${section === item.id ? 'is-active' : ''}`}
                      aria-current={section === item.id ? 'page' : undefined}
                      title={t(item.descriptionKey)}
                      onClick={() => setSection(item.id)}
                    >
                      <span className="settings-nav-dot" aria-hidden="true" />
                      <span>{t(item.labelKey)}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>

          <footer className="settings-sidebar-foot">
            <p className="settings-sidebar-profile">{t('settings.activeProfile', { name: state.profile.name })}</p>
            <p className="settings-sidebar-note">{t('settings.globalNote')}</p>
          </footer>
        </aside>

        <section className="settings-main" aria-labelledby="settings-section-title">
          <header className="settings-main-head">
            <div>
              <h3 id="settings-section-title">{t(activeSection.labelKey)}</h3>
              <p>{t(activeSection.descriptionKey)}</p>
            </div>
            <div className="settings-main-actions">
              {saveState !== 'idle' && (
                <span className={`settings-save-state ${saveState}`} role="status" aria-live="polite">
                  {t(saveState === 'saving' ? 'settings.saving' : 'settings.saved')}
                </span>
              )}
              <button
                type="button"
                className="icon-button settings-close"
                aria-label={t('settings.close')}
                title={t('settings.close')}
                onClick={onClose}
              >
                <CloseIcon />
              </button>
            </div>
          </header>
          <div className="settings-content" key={section} role="region" aria-label={t(activeSection.labelKey)}>
            {renderSection()}
          </div>
        </section>
      </div>
    </div>
  );
}

const SETTINGS_FALLBACK = SETTINGS_SECTIONS[0]!;
