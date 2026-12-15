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

/** "青轴 · 清脆的咔嗒声": the switch type, then how it sounds. A pack added to sounds/ keeps its own description. */
export function packLine(locale: Locale, pack: PackInfo): string | null {
  const id = `pack.${pack.id}`;
  return id in catalog[locale] ? t(locale, id as MessageId) : pack.description;
}
