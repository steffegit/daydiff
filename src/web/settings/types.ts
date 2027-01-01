import type { Locale, Profile, ReviewState } from '../../contracts.js';
import type { Theme } from '../theme.js';

export interface SettingsSectionProps {
  state: ReviewState;
  profiles: Profile[];
  profileId: string;
  onProfileChange: (id: string) => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  onClose: () => void;
  onChanged: (extra?: string[]) => Promise<void>;
  onPurged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
  onNavigateSection?: (sectionId: string) => void;
}
