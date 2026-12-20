import type { ReactNode } from "react";
import { SettingsIcon, XIcon } from "lucide-react";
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
        <Dialog.Overlay className="fixed inset-0 bg-slate-950/25 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="settings-sheet fixed inset-y-0 right-0 flex w-[min(360px,100%)] flex-col border-l bg-background text-foreground shadow-xl select-none motion-safe:duration-200 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:slide-out-to-right motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:slide-in-from-right"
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
  onClick,
  children,
}: {
  label: string;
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
        {label}
        {children}
      </button>
    );
  }
  return (
    <label className={row}>
      {label}
      {children}
    </label>
  );
}
