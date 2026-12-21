import { version } from "../../package.json";
import type { CoreUpdateStatus, DesktopCore, DesktopUpdater, UpdaterStatus } from "../desktop/protocol";

export const DEMO_CORE_VERSION = "1.0.0";

function channel<T>(current: T) {
  const listeners = new Set<(value: T) => void>();
  return {
    status: async () => current,
    onStatus(cb: (value: T) => void) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    publish(value: T) {
      current = value;
      for (const cb of listeners) cb(current);
      return current;
    },
  };
}

/** Preview both update paths without contacting the shell or installing anything. */
export function createDemoUpdates() {
  const [major, minor] = version.split(".");
  const latest = `${major}.${Number(minor) + 1}.0`;
  const pkg = channel<UpdaterStatus>({ phase: "available", version: latest });
  const cli = channel<CoreUpdateStatus>({ phase: "available", current: DEMO_CORE_VERSION, latest: "1.0.1" });
  let auto = true;
  let installed = version;
  const updater: DesktopUpdater = {
    status: pkg.status,
    onStatus: pkg.onStatus,
    check: async () => ({ version: installed, available: installed === latest ? undefined : latest }),
    getAutoCheck: async () => auto,
    setAutoCheck: async (enabled) => { auto = enabled; },
    async download() {
      pkg.publish({ phase: "downloaded", version: latest, percent: 100 });
    },
    async install() {
      installed = latest;
      pkg.publish({ phase: "idle" });
    },
  };
  const core: DesktopCore = {
    status: cli.status,
    onStatus: cli.onStatus,
    check: cli.status,
    async upgrade() {
      const { latest } = await cli.status();
      return cli.publish({ phase: "current", current: latest, latest });
    },
  };
  return { updater, core };
}

let shared: ReturnType<typeof createDemoUpdates> | undefined;
export function getDemoUpdates() {
  return shared ??= createDemoUpdates();
}
