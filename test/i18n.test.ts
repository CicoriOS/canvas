import { expect, test } from "vitest";
import ar from "@cicorios/i18n/messages/ar/canvas.json";
import en from "@cicorios/i18n/messages/en/canvas.json";
import kk from "@cicorios/i18n/messages/kk-Cyrl/canvas.json";
import ru from "@cicorios/i18n/messages/ru/canvas.json";
import tr from "@cicorios/i18n/messages/tr/canvas.json";
import uk from "@cicorios/i18n/messages/uk/canvas.json";
import uz from "@cicorios/i18n/messages/uz-Latn/canvas.json";
import yue from "@cicorios/i18n/messages/yue-Hant/canvas.json";
import zh from "@cicorios/i18n/messages/zh-Hans/canvas.json";
import zhHant from "@cicorios/i18n/messages/zh-Hant/canvas.json";
import { LOCALES, htmlDir, htmlLang, isChineseLocale, setCanvasRegion, setLocale, t } from "../src/i18n";

const catalogs = { ar, en, kk, ru, tr, uk, uz, yue, zh, zhHant };
const isPluralVariant = (catalog: Record<string, string>, key: string) => {
  const match = /^(.*)\.(zero|one|two|few|many|other)$/.exec(key);
  return match !== null && match[1]! in zh;
};

test("every supported locale defines the same keys and the same placeholders", () => {
  const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  const source: Record<string, string> = zh;
  const keys = Object.keys(source).sort();
  for (const rawCatalog of Object.values(catalogs)) {
    const catalog: Record<string, string> = rawCatalog;
    expect(Object.keys(catalog).filter((k) => !isPluralVariant(catalog, k)).sort()).toEqual(keys);
    for (const k of keys) {
      const value = catalog[k] ?? catalog[`${k}.other`];
      expect(value, k).toBeDefined();
      expect(holes(value!), k).toEqual(holes(source[k]!));
    }
  }
});

test("region controls the product name and hides unsupported recharge prompts regardless of language", () => {
  try {
    for (const locale of LOCALES) {
      setLocale(locale);
      setCanvasRegion(true);
      expect(t("set.row.version.d")).toContain("画卷");
      expect(t("instant.rechargeRequired")).toBe(t("instant.unavailable"));
      setCanvasRegion(false);
      expect(t("set.row.version.d")).toContain("Cicori Canvas");
      expect(t("instant.rechargeRequired")).not.toBe(t("instant.unavailable"));
    }
  } finally { setCanvasRegion(false); }
});

test("t fills placeholders and follows every locale", () => {
  setLocale("en");
  expect(t("turn.calls", { n: 3 })).toBe("3 tool calls");
  setLocale("zh");
  expect(t("turn.calls", { n: 3 })).toBe("进行了 3 次调用");
  setLocale("ru");
  expect(t("turn.calls", { n: 1 })).toBe("1 вызов инструментов");
  expect(t("turn.calls", { n: 3 })).toBe("3 вызова инструментов");
  expect(t("turn.calls", { n: 5 })).toBe("5 вызовов инструментов");
  setLocale("uk");
  expect(t("turn.calls", { n: 2 })).toBe("2 виклики інструментів");
  expect(t("turn.calls", { n: 5 })).toBe("5 викликів інструментів");
  setLocale("tr");
  expect(t("turn.calls", { n: 3 })).toBe("3 araç çağrısı");
  setLocale("zh-Hant");
  expect(t("turn.calls", { n: 3 })).toBe("3 次工具呼叫");
  setLocale("zh");
});

test("locale metadata maps to HTML language tags and Chinese-script grouping", () => {
  expect(htmlLang("zh")).toBe("zh-CN");
  expect(htmlLang("zh-Hant")).toBe("zh-TW");
  expect(htmlLang("ru")).toBe("ru");
  expect(htmlLang("ar")).toBe("ar");
  expect(htmlDir("ar")).toBe("rtl");
  expect(htmlDir("en")).toBe("ltr");
  expect(isChineseLocale("yue-Hant")).toBe(true);
  expect(isChineseLocale("en")).toBe(false);
});
