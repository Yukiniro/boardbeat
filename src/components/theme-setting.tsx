import { useSyncExternalStore } from "react";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { isLocalePreference, t, type Locale, type LocalePreference } from "@/lib/i18n";
import {
  isThemePreference,
  readThemePreference,
  setThemePreference,
  subscribeThemePreference,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ThemeSetting({ locale }: { locale: Locale }) {
  const preference = useSyncExternalStore(
    subscribeThemePreference,
    readThemePreference,
    () => "system" as const,
  );

  return (
    <ChoiceSection
      title={t(locale, "appearance")}
      hint={t(locale, "appearanceHint")}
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
    <ChoiceSection
      title={t(locale, "language")}
      value={preference}
      columns={2}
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

function ChoiceSection({
  title,
  hint,
  value,
  options,
  columns = 3,
  onChange,
}: {
  title: string;
  hint?: string;
  value: string;
  options: { value: string; label: string }[];
  columns?: 2 | 3;
  onChange: (value: string) => void;
}) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium">{title}</h2>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <RadioGroup
        value={value}
        onValueChange={onChange}
        className={cn("gap-2", columns === 2 ? "grid-cols-2" : "grid-cols-3")}
        aria-label={title}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors hover:bg-muted/50",
              option.value === value && "border-primary bg-muted/60",
            )}
          >
            <RadioGroupItem value={option.value} />
            <span className="text-sm font-medium whitespace-nowrap">{option.label}</span>
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}
