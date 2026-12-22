import type { ReactNode } from "react";
import { ChevronDownIcon, SettingsIcon, XIcon } from "lucide-react";
import { Dialog } from "radix-ui";

import { Button } from "@/components/ui/button";
import { t, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function SettingsSheet({
  locale,
  open,
  onOpenChange,
  children,
}: {
  locale: Locale;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const title = t(locale, "preferences");
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          title={title}
          aria-label={title}
          className="settings-entry text-muted-foreground"
        >
          <SettingsIcon className="size-[18px]" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-(--frost-scrim) motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            // Radix can still route Escape to the sheet on a nested dialog's first frame.
            if (!(event.target instanceof Element)) return;
            const close = event.target
              .closest('[role="dialog"]')
              ?.querySelector<HTMLButtonElement>("[data-panel-close]");
            if (!close) return;
            event.preventDefault();
            close.click();
          }}
          className="settings-sheet fixed inset-y-0 right-0 flex w-[min(360px,100%)] flex-col frost-raised border-l border-(--frost-stroke) text-foreground shadow-xl select-none motion-safe:duration-200 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:slide-out-to-right motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:slide-in-from-right"
        >
          <div className="flex items-center justify-between gap-4 border-b py-3 pr-3 pl-5">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t(locale, "close")}>
                <XIcon />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pt-4 pb-6">
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      {title && <h3 className="px-3.5 text-xs font-medium text-muted-foreground">{title}</h3>}
      <div className="divide-y divide-(--background) rounded-xl bg-(--surface)">{children}</div>
    </section>
  );
}

const row =
  "flex min-h-11 w-full items-center justify-between gap-4 px-3.5 py-1.5 text-left text-sm font-medium";

export function SettingsRow({
  label,
  hint,
  disabled,
  onClick,
  children,
}: {
  label: string;
  /** A short line under the label, e.g. why the control is unavailable. */
  hint?: string;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        className={cn(
          row,
          "first:rounded-t-xl last:rounded-b-xl hover:bg-[color-mix(in_srgb,var(--surface),var(--foreground)_5%)]",
        )}
        onClick={onClick}
      >
        <span className="shrink-0">{label}</span>
        {children}
      </button>
    );
  }
  return (
    <label className={row}>
      <span className={cn(hint ? "min-w-0" : "shrink-0", disabled && "text-muted-foreground")}>
        {label}
        {hint && (
          <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{hint}</span>
        )}
      </span>
      {children}
    </label>
  );
}

export function SelectSetting({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <SettingsRow label={label} disabled={disabled}>
      <span
        className={cn(
          "relative flex min-w-0 items-center text-[13px] font-normal text-muted-foreground",
          disabled && "opacity-50",
        )}
      >
        <select
          value={value}
          disabled={disabled}
          aria-label={label}
          title={options.find((option) => option.value === value)?.label}
          onChange={(event) => onChange(event.target.value)}
          className="min-w-0 appearance-none truncate rounded-md py-1 pr-5 pl-2 text-right [text-align-last:right]"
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
