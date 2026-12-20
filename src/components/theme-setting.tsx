import { useSyncExternalStore } from "react";
import { ChevronDownIcon } from "lucide-react";

import { SettingsRow } from "@/components/settings-sheet";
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

function SelectSetting({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <SettingsRow label={label}>
      <span className="relative flex items-center text-[13px] font-normal text-muted-foreground">
        <select
          value={value}
          aria-label={label}
          onChange={(event) => onChange(event.target.value)}
          className="appearance-none rounded-md py-1 pr-5 pl-2 text-right [text-align-last:right]"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon size={14} className="pointer-events-none absolute right-0" />
      </span>
    </SettingsRow>
  );
}
