import { version } from "../../package.json";
import { DEFAULT_APPROVAL_MODE, type DeviceSettings, type ModelOption, type Orchestration, type SafetySettings, type SettingsApi, type UsageEntry } from "../core/settings";
import { DEMO_CORE_VERSION, getDemoUpdates } from "./updates";
const MODELS: ModelOption[] = [
  { id: "cgs/claude-opus-4.5", label: "Claude Opus 4.5", thinking: ["low", "medium", "high", "max"] },
  { id: "cgs/claude-sonnet-4.5", label: "Claude Sonnet 4.5", thinking: ["low", "medium", "high"] },
  { id: "cgs/gpt-5", label: "GPT-5", thinking: ["minimal", "low", "medium", "high"] },
  { id: "cgs/gemini-3-pro", label: "Gemini 3 Pro", thinking: ["low", "high"] },
];

const DEFAULTS: Orchestration = {
  main: { model: "cgs/claude-opus-4.5", thinking: "auto" },
  agents: [
    { name: "explore", builtIn: true, model: "cgs/claude-sonnet-4.5", thinking: "low" },
    { name: "plan", builtIn: true, model: "", thinking: "" },
    { name: "task", builtIn: true, model: "", thinking: "" },
    { name: "reviewer", builtIn: true, model: "cgs/gpt-5", thinking: "high" },
  ],
  web: "",
};

export function demoSettings(signOut: () => void): SettingsApi {
  const now = Date.now();
  const entries: UsageEntry[] = [];
  const serverEntries: UsageEntry[] = [];
  for (let day = 0; day < 90; day++) {
    if (day % 5 === 3) continue;
    for (const [i, model] of MODELS.entries()) {
      if ((day + i) % 3 === 0) continue;
      const n = (day * 7 + i * 13) % 28 + 3;
      const entry: UsageEntry = {
        at: now - day * 86_400_000,
        model: model.label,
        project: ["conduit-web", "payments-api", "notes"][(day + i) % 3]!,
        input: n * 1870,
        cacheRead: n * 8192,
        output: n * 412,
        cost: n * [0.22, 0.078, 0.05, 0.039][i]!,
        cacheSavings: n * [0.113, 0.04, 0.027, 0.019][i]!,
      };
      entries.push(entry);
      serverEntries.push({ ...entry, project: "" });
      // Simulate additional usage from another device or API key on some days.
      if ((day + i) % 4 === 0) {
        serverEntries.push({
          ...entry,
          project: "",
          input: Math.round(entry.input * 0.45),
          cacheRead: Math.round(entry.cacheRead * 0.45),
          output: Math.round(entry.output * 0.45),
          cost: entry.cost * 0.45,
          cacheSavings: entry.cacheSavings * 0.45,
        });
      }
    }
  }
  let layout = structuredClone(DEFAULTS);
  let safety: SafetySettings = { approvalMode: DEFAULT_APPROVAL_MODE };
  const desktopDemo =
    import.meta.env.DEV
    && import.meta.env.MODE === "desktop"
    && typeof window !== "undefined"
    && window.cgsDesktop !== undefined
    && new URLSearchParams(window.location.search).has("demo");
  const demoUpdates = desktopDemo ? getDemoUpdates() : undefined;
  let device: DeviceSettings = {
    version: desktopDemo ? DEMO_CORE_VERSION : version,
    ...(desktopDemo ? { packageVersion: version } : {}),
    remote: false,
    hasPassword: false,
    autoUpdate: true,
    fingerprint: { emoji: ["🦊", "🌵", "🚀", "🎲", "🍉", "🐳", "🎈", "🔔", "🪁", "🍀", "🧩", "🌙"], zh: [], en: [] },
  };
  return {
    preview: true,
    usage: async () => ({ currency: "CNY", entries, serverEntries, serverStatus: "ok" }),
    safety: {
      read: async () => ({ ...safety }),
      save: async (next) => (safety = { approvalMode: next.approvalMode }),
    },
    agents: {
      read: async () => ({ models: MODELS, layout, defaults: DEFAULTS }),
      save: async (next) => (layout = structuredClone(next)),
    },
    device: {
      read: async () => device,
      setRemote: async (remote, password) => {
        if (remote && !device.hasPassword && password === undefined) throw new Error("password_required");
        return (device = { ...device, remote, hasPassword: device.hasPassword || password !== undefined });
      },
      setPassword: async () => device,
      setAutoUpdate: async (autoUpdate) => {
        await demoUpdates?.updater.setAutoCheck(autoUpdate);
        return (device = { ...device, autoUpdate });
      },
      checkUpdate: async () => (demoUpdates ? demoUpdates.updater.check() : { version: device.version }),
      signOut: async () => signOut(),
    },
  };
}
