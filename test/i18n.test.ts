import { expect, test } from "vitest";
import en from "@cicorios/i18n/messages/en/canvas.json";
import zh from "@cicorios/i18n/messages/zh-Hans/canvas.json";
import { setCanvasRegion, setLocale, t } from "../src/i18n";

test("both languages define the same keys and the same placeholders", () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
  const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(zh) as (keyof typeof zh)[]) expect(holes(en[k]), k).toEqual(holes(zh[k]));
});

test("region controls the product name and hides unsupported recharge prompts regardless of language", () => {
  try {
    for (const locale of ["en", "zh"] as const) {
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

test("t fills placeholders and follows the locale", () => {
  setLocale("en");
  expect(t("turn.calls", { n: 3 })).toBe("3 tool calls");
  setLocale("zh");
  expect(t("turn.calls", { n: 3 })).toBe("进行了 3 次调用");
});
