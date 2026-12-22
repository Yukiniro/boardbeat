import type { ReactElement, ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Dialog } from "radix-ui";

import { Button } from "@/components/ui/button";
import { t, type Locale } from "@/lib/i18n";

export function PanelDialog({
  locale,
  title,
  trigger,
  children,
}: {
  locale: Locale;
  title: string;
  trigger: ReactElement;
  children: ReactNode;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-(--frost-scrim) backdrop-blur-xs" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 flex max-h-[90svh] w-[calc(100%-2rem)] max-w-sm -translate-1/2 flex-col gap-5 overflow-y-auto frost-raised rounded-2xl border border-(--frost-stroke) p-5 text-popover-foreground shadow-xl select-none"
        >
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button data-panel-close variant="ghost" size="icon" aria-label={t(locale, "close")}>
                <XIcon />
              </Button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
