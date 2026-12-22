import { afterEach, expect, test, vi } from "vitest";
import { deliverAlert, readAlerts, saveAlerts } from "../../src/desktop/alerts";
import type { DesktopShell } from "../../src/desktop/protocol";
import type { TabSession } from "../../src/ui/tabs/runtime";

afterEach(() => vi.unstubAllGlobals());

test("the default alert tone is piano, including for saved settings without a valid tone", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  expect(readAlerts().tone).toBe("piano");
  storage.set("cgs.desktop.alerts", JSON.stringify({ volume: 40 }));
  expect(readAlerts()).toMatchObject({ tone: "piano", volume: 40 });
  storage.set("cgs.desktop.alerts", JSON.stringify({ tone: "flute" }));
  expect(readAlerts().tone).toBe("flute");
});

test("foreground audio, background banners and event mutes are independent", () => {
  const played: [string, number][] = [];
  vi.stubGlobal("Audio", class {
    volume = 1;
    constructor(readonly src: string) {}
    async play() { played.push([this.src, this.volume]); }
    pause() {}
  });
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  const notifyAttention = vi.fn();
  const shell = { notifyAttention } as unknown as DesktopShell;
  const tab = { id: "t1", deviceKey: "other", state: { title: "Test" } } as TabSession;
  saveAlerts({ ...readAlerts(), tone: "piano", volume: 38, mutedSounds: ["error"], mutedBanners: ["waiting"] });
  deliverAlert({ tab, kind: "done", foreground: true }, shell);
  expect(played).toEqual([[expect.stringContaining("piano-done.ogg"), 0.19]]);
  expect(notifyAttention).not.toHaveBeenCalled();
  deliverAlert({ tab, kind: "error", foreground: false }, shell);
  expect(played).toHaveLength(1);
  expect(notifyAttention).toHaveBeenCalledWith(expect.objectContaining({ tabId: "t1", deviceKey: "other" }));
  deliverAlert({ tab, kind: "waiting", foreground: false }, shell);
  expect(notifyAttention).toHaveBeenCalledTimes(1);
  expect(played[1]?.[0]).toContain("piano-waiting.ogg");
  saveAlerts({ ...readAlerts(), tone: "flute", volume: 100, banner: false });
  deliverAlert({ tab, kind: "safeguard", foreground: false }, shell);
  expect(played[2]).toEqual([expect.stringContaining("flute-safeguard.ogg"), 0.5]);
  expect(notifyAttention).toHaveBeenCalledTimes(1);
});
