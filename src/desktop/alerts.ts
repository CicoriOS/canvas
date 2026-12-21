import { canvasName, t } from "../i18n";
import { plainTitle } from "../ui/format";
import type { AttentionEvent } from "../ui/tabs/runtime";
import type { DesktopShell } from "./protocol";

export type AlertKind = AttentionEvent["kind"];
export const alertLabels = {
  waiting: "set.row.notifyInput",
  done: "set.row.notifyDone",
  safeguard: "sg.notify.title",
  error: "set.row.notifyError",
} as const satisfies Record<AlertKind, string>;

interface AlertSettings {
  tone: "flute" | "piano";
  volume: number;
  sound: boolean;
  banner: boolean;
  mutedSounds: AlertKind[];
  mutedBanners: AlertKind[];
}

const key = "cgs.desktop.alerts";
const defaults: AlertSettings = { tone: "flute", volume: 70, sound: true, banner: true, mutedSounds: [], mutedBanners: [] };
const files = import.meta.env.MODE === "desktop" || import.meta.env.DEV
  ? import.meta.glob<string>("./sounds/*.ogg", { eager: true, import: "default", query: "?url" })
  : {};

export function readAlerts(): AlertSettings {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!value) return defaults;
    return {
      tone: value.tone === "piano" ? "piano" : "flute",
      volume: Number.isFinite(value.volume) ? Math.max(0, Math.min(100, value.volume)) : defaults.volume,
      sound: value.sound !== false,
      banner: value.banner !== false,
      mutedSounds: Array.isArray(value.mutedSounds) ? value.mutedSounds : [],
      mutedBanners: Array.isArray(value.mutedBanners) ? value.mutedBanners : [],
    };
  } catch {
    return defaults;
  }
}

export function saveAlerts(value: AlertSettings) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function watchAlerts(refresh: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === key || event.key === null) refresh();
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

let playing: HTMLAudioElement | undefined;
export async function playAlert(kind: AlertKind, { volume, tone }: AlertSettings) {
  playing?.pause();
  const audio = new Audio(files[`./sounds/${tone}-${kind}.ogg`]);
  playing = audio;
  audio.volume = (volume / 100) * 0.5;
  await audio.play();
}

export function deliverAlert({ tab, kind, foreground, title }: AttentionEvent, shell?: DesktopShell, device?: string) {
  const prefs = readAlerts();
  if (prefs.sound && prefs.volume && !prefs.mutedSounds.includes(kind)) {
    void playAlert(kind, prefs).catch((error) => {
      if (error.name !== "AbortError") console.warn(`${canvasName()} alert playback failed`, error);
    });
  }
  if (foreground || !prefs.banner || prefs.mutedBanners.includes(kind)) return;
  const label = t(alertLabels[kind]);
  // Never send a command, question, or private session contents to the lock screen.
  shell?.notifyAttention?.({
    title: device ? `${device} · ${label}` : label,
    body: tab.incognito ? canvasName() : plainTitle(title || tab.state.title) || canvasName(),
    deviceKey: tab.deviceKey, tabId: tab.id, childId: tab.state.childId,
    sessionPath: tab.sessionPath, cwd: tab.cwd,
  });
}
