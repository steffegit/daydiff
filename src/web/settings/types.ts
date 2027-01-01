import type {
  GlobalSettings,
  GlobalSettingsPatch,
  Locale,
  Profile,
  ReviewState,
  ThemePreference,
} from '../../contracts.js';

export interface SettingsSectionProps {
  state: ReviewState;
  profiles: Profile[];
  profileId: string;
  onProfileChange: (id: string) => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  settings: GlobalSettings;
  updateSettings: (patch: GlobalSettingsPatch) => Promise<GlobalSettings>;
  onTimezoneChange: (timezone: string) => Promise<void>;
  onClose: () => void;
  onChanged: (extra?: string[]) => Promise<void>;
  onPurged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
  onNavigateSection?: (sectionId: string) => void;
}
