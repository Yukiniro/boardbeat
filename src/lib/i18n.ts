import type { PackInfo } from "@/lib/boardbeat";
import messages from "@/messages.json";

export type Locale = keyof typeof messages;
export type LocalePreference = "system" | Locale;
export type MessageId = keyof (typeof messages)["zh-CN"];

const catalog: Record<Locale, Record<MessageId, string>> = messages;

export function t(locale: Locale, id: MessageId): string {
  return catalog[locale][id];
}

// Used while the first status request is pending or the backend is unavailable.
export function initialLocale(language: string): Locale {
  if (!/^zh(?:-|$)/i.test(language)) return "en";
  return /^zh-(?:Hant|TW|HK|MO)(?:-|$)/i.test(language) ? "zh-TW" : "zh-CN";
}

export function isLocalePreference(value: string): value is LocalePreference {
  return value === "system" || value in catalog;
}

export function packName(locale: Locale, pack: PackInfo): string {
  const id = `packName.${pack.id}`;
  return id in catalog[locale] ? t(locale, id as MessageId) : pack.name;
}

export function packLine(locale: Locale, pack: PackInfo): string | null {
  const id = `pack.${pack.id}`;
  return id in catalog[locale] ? t(locale, id as MessageId) : pack.description;
}
