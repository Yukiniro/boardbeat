import type { PackInfo } from "@/lib/boardbeat";
import messages from "@/messages.json";

export type Locale = keyof typeof messages;
export type LocalePreference = "system" | Locale;
export type MessageId = keyof (typeof messages)["zh-CN"];

const catalog: Record<Locale, Record<MessageId, string>> = messages;

export function t(locale: Locale, id: MessageId): string {
  return catalog[locale][id];
}

export function isLocalePreference(value: string): value is LocalePreference {
  return value === "system" || value in catalog;
}

export function packLine(locale: Locale, pack: PackInfo): string | null {
  const id = `pack.${pack.id}`;
  return id in catalog[locale] ? t(locale, id as MessageId) : pack.description;
}
