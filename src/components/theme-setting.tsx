import { useSyncExternalStore } from "react";

import { SelectSetting } from "@/components/settings-sheet";
import { isLocalePreference, t, type Locale, type LocalePreference } from "@/lib/i18n";
import {
  isThemePreference,
  readThemePreference,
  setThemePreference,
  subscribeThemePreference,
} from "@/lib/theme";

export function ThemeSetting({ locale }: { locale: Locale }) {
  const preference = useSyncExternalStore(
    subscribeThemePreference,
    readThemePreference,
    () => "system" as const,
  );

  return (
    <SelectSetting
      label={t(locale, "appearance")}
      value={preference}
      options={[
        { value: "system", label: t(locale, "themeSystem") },
        { value: "light", label: t(locale, "themeLight") },
        { value: "dark", label: t(locale, "themeDark") },
      ]}
      onChange={(value) => {
        if (isThemePreference(value)) setThemePreference(value);
      }}
    />
  );
}

export function LanguageSetting({
  locale,
  preference,
  onChange,
}: {
  locale: Locale;
  preference: LocalePreference;
  onChange: (preference: LocalePreference) => void;
}) {
  return (
    <SelectSetting
      label={t(locale, "language")}
      value={preference}
      options={[
        { value: "system", label: t(locale, "localeSystem") },
        { value: "zh-CN", label: t(locale, "localeZh") },
        { value: "zh-TW", label: t(locale, "localeTw") },
        { value: "en", label: t(locale, "localeEn") },
      ]}
      onChange={(value) => {
        if (isLocalePreference(value)) onChange(value);
      }}
    />
  );
}
