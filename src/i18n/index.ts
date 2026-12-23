import { createI18n, matchLocale, textDirection, type CatalogLocale, type I18n } from "@cicorios/i18n";
import canvasAr from "@cicorios/i18n/messages/ar/canvas.json";
import canvasEn from "@cicorios/i18n/messages/en/canvas.json";
import canvasKk from "@cicorios/i18n/messages/kk-Cyrl/canvas.json";
import canvasRu from "@cicorios/i18n/messages/ru/canvas.json";
import canvasTr from "@cicorios/i18n/messages/tr/canvas.json";
import canvasUk from "@cicorios/i18n/messages/uk/canvas.json";
import canvasUz from "@cicorios/i18n/messages/uz-Latn/canvas.json";
import canvasYue from "@cicorios/i18n/messages/yue-Hant/canvas.json";
import canvasZh from "@cicorios/i18n/messages/zh-Hans/canvas.json";
import canvasZhHant from "@cicorios/i18n/messages/zh-Hant/canvas.json";
import { useSyncExternalStore } from "react";
import { desktop } from "../ui/desktop";

export type MessageKey = keyof typeof canvasZh;

/** UI locale codes. `zh` is Simplified Chinese; the other codes match catalog locale tags. */
export const LOCALES = ["zh", "en", "zh-Hant", "yue-Hant", "ru", "uk", "uz-Latn", "kk-Cyrl", "tr", "ar"] as const;
export type Locale = typeof LOCALES[number];
export type LocalePreference = Locale | "system";

const CATALOG_LOCALE: Record<Locale, CatalogLocale> = {
  zh: "zh-Hans", en: "en", "zh-Hant": "zh-Hant", "yue-Hant": "yue-Hant",
  ru: "ru", uk: "uk", "uz-Latn": "uz-Latn", "kk-Cyrl": "kk-Cyrl", tr: "tr",
  ar: "ar",
};
const LOCALE_BY_CATALOG: Record<CatalogLocale, Locale> = {
  "zh-Hans": "zh", en: "en", "zh-Hant": "zh-Hant", "yue-Hant": "yue-Hant",
  ru: "ru", uk: "uk", "uz-Latn": "uz-Latn", "kk-Cyrl": "kk-Cyrl", tr: "tr",
  ar: "ar",
};
const MESSAGES = {
  "zh-Hans": canvasZh, en: canvasEn, "zh-Hant": canvasZhHant, "yue-Hant": canvasYue,
  ru: canvasRu, uk: canvasUk, "uz-Latn": canvasUz, "kk-Cyrl": canvasKk, tr: canvasTr,
  ar: canvasAr,
} as const;
const I18N = Object.fromEntries(LOCALES.map((locale) => [
  locale,
  createI18n({ locale: CATALOG_LOCALE[locale], messages: MESSAGES, fallback: "en", strict: true }),
])) as Record<Locale, I18n>;

export const LOCALE_NAMES: Record<Locale, string> = {
  zh: "简体中文", en: "English", "zh-Hant": "繁體中文", "yue-Hant": "繁体中文（粤）",
  ru: "Русский", uk: "Українська", "uz-Latn": "Oʻzbekcha", "kk-Cyrl": "Қазақша", tr: "Türkçe",
  ar: "العربية",
};
const HTML_LANG: Record<Locale, string> = {
  zh: "zh-CN", en: "en", "zh-Hant": "zh-TW", "yue-Hant": "yue-Hant",
  ru: "ru", uk: "uk", "uz-Latn": "uz-Latn", "kk-Cyrl": "kk-Cyrl", tr: "tr",
  ar: "ar",
};

const STORAGE_KEY = "cgs.locale";
const isLocale = (value: string): value is Locale => (LOCALES as readonly string[]).includes(value);

function storedLocale(): LocalePreference {
  if (desktop) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "system" || (saved !== null && isLocale(saved))) return saved as LocalePreference;
    } catch { /* Storage unavailable. */ }
  }
  return "system";
}

let preference = storedLocale();
const resolveLocale = (): Locale => {
  if (preference !== "system") return preference;
  const lang = desktop?.systemLocale || globalThis.navigator?.language;
  const matched = matchLocale(lang);
  return matched ? LOCALE_BY_CATALOG[matched] : "zh";
};
let current = resolveLocale();
const listeners = new Set<() => void>();
const preferenceListeners = new Set<() => void>();
let mainland = false;
export const canvasName = () => mainland ? "画卷" : "Cicori Canvas";
/** The Conduit remote-connection page is its own product surface, even when it shares the Canvas UI. */
export const isConduitPage = () => import.meta.env.MODE === "connect"
  || (typeof location !== "undefined" && (location.pathname === "/conduit" || location.pathname.startsWith("/conduit/")));
export const appName = () => isConduitPage() ? "Cicori Conduit" : canvasName();
export function setCanvasRegion(next: boolean) {
  if (mainland === next) return;
  mainland = next;
  for (const cb of listeners) cb();
}

export const getLocale = (): Locale => current;
export const htmlLang = (locale: Locale = current): string => HTML_LANG[locale];
export const htmlDir = (locale: Locale = current): "rtl" | "ltr" => textDirection(CATALOG_LOCALE[locale]);
/** Apply the active locale to the document root; called on boot and after every language change. */
export function applyDocumentLocale(locale: Locale = current): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = HTML_LANG[locale];
  document.documentElement.dir = htmlDir(locale);
}
/** Chinese-script locales share the existing Chinese product data (fingerprints, marks, titles). */
export const isChineseLocale = (locale: Locale): boolean => locale === "zh" || locale === "zh-Hant" || locale === "yue-Hant";

/**
 * Plugins use the explicit desktop choice or the full OS language tag in system mode.
 */
export function getEffectiveLocaleTag(): string {
  if (preference !== "system") return CATALOG_LOCALE[preference];
  const raw = (desktop?.systemLocale || globalThis.navigator?.language || "en").trim().replaceAll("_", "-");
  return /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(raw) ? raw : "en";
}

function updateLocale(): void {
  const next = resolveLocale();
  if (next === current) return;
  current = next;
  applyDocumentLocale(next);
  for (const cb of listeners) cb();
}

if (typeof window !== "undefined") {
  applyDocumentLocale(current);
  window.addEventListener("languagechange", updateLocale);
  if (desktop) window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) applyPreference(storedLocale());
  });
}

function applyPreference(next: LocalePreference): void {
  if (next === preference) return;
  preference = next;
  updateLocale();
  for (const cb of preferenceListeners) cb();
}

export function setLocale(next: LocalePreference): void {
  if (desktop) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch { /* Keep the choice for this session. */ }
  }
  applyPreference(next);
}

const subscribePreference = (cb: () => void) => (preferenceListeners.add(cb), () => preferenceListeners.delete(cb));
export function useLocalePreference(): LocalePreference {
  return useSyncExternalStore(subscribePreference, () => preference);
}

/** Translates `key`, filling `{name}` placeholders. Not reactive: components use `useT` so they re-render on a language change. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const resolvedKey = mainland && key === "instant.rechargeRequired" ? "instant.unavailable" : key;
  return I18N[current].t(resolvedKey, {
    ...params,
    brand: canvasName(),
    core: "Cicori Coda",
    product: "Cicori Conduit",
  });
}

export const subscribeLocale = (cb: () => void) => (listeners.add(cb), () => listeners.delete(cb));
/** Plugins get the raw OS tag, which can change without the built-in locale changing (en-US -> ja-JP): watch the browser too. */
export const subscribeEffectiveLocale = (cb: () => void) => {
  const offPreference = subscribePreference(cb);
  if (typeof window !== "undefined") window.addEventListener("languagechange", cb);
  return () => {
    offPreference();
    if (typeof window !== "undefined") window.removeEventListener("languagechange", cb);
  };
};

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale);
}
export function useEffectiveLocaleTag(): string {
  return useSyncExternalStore(subscribeEffectiveLocale, getEffectiveLocaleTag);
}
/** `t` bound to a subscription: the calling component re-renders when the language changes. */
export function useT(): typeof t {
  useLocale();
  useSyncExternalStore(subscribeLocale, canvasName);
  return t;
}
