import { useSyncExternalStore } from "react";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  isThemePreference,
  readThemePreference,
  setThemePreference,
  subscribeThemePreference,
  type ThemePreference,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

export function ThemeSetting() {
  const preference = useSyncExternalStore(
    subscribeThemePreference,
    readThemePreference,
    () => "system" as const,
  );

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium">外观</h2>
        <span className="text-xs text-muted-foreground">立即生效，下次打开时保持</span>
      </div>
      <RadioGroup
        value={preference}
        onValueChange={(value) => {
          if (isThemePreference(value)) setThemePreference(value);
        }}
        className="grid-cols-3 gap-2"
        aria-label="外观"
      >
        {OPTIONS.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors hover:bg-muted/50",
              option.value === preference && "border-primary bg-muted/60",
            )}
          >
            <RadioGroupItem value={option.value} />
            <span className="text-sm font-medium">{option.label}</span>
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}
