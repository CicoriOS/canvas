import { useSyncExternalStore } from "react";
import { desktop } from "../ui/desktop";
import type { CoreUpdateStatus, UpdaterStatus } from "./protocol";

const source = import.meta.env.DEV && import.meta.env.MODE === "desktop" && desktop && new URLSearchParams(location.search).has("demo")
  ? (await import("../demo/updates")).getDemoUpdates()
  : desktop;

/** One subscription per update source for the gear, navigation, section and rows. */
function statusStore<T>(api?: { status(): Promise<T>; onStatus(cb: (status: T) => void): () => void }) {
  const listeners = new Set<() => void>();
  let current: T | undefined;
  let stop: (() => void) | undefined;
  const snapshot = () => current;
  function subscribe(listener: () => void) {
    listeners.add(listener);
    if (api && listeners.size === 1) {
      let pending = true;
      const publish = (next: T) => {
        pending = false;
        current = next;
        for (const notify of listeners) notify();
      };
      const off = api.onStatus(publish);
      stop = () => { pending = false; off(); };
      // A push can overtake the initial IPC response.
      void api.status().then((value) => { if (pending) publish(value); }, () => {});
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        stop?.();
        stop = undefined;
        current = undefined;
      }
    };
  }
  return () => useSyncExternalStore(subscribe, snapshot, snapshot);
}

const usePackageStatus = statusStore<UpdaterStatus>(source?.updater);
const useCoreStatus = statusStore<CoreUpdateStatus>(source?.core);

export function useUpdaterState() {
  const status = usePackageStatus();
  return { api: source?.updater, status, available: status?.phase === "available" || status?.phase === "downloaded" };
}

export function useCoreUpdateState() {
  const status = useCoreStatus();
  return { api: source?.core, status, available: status?.phase === "available" };
}

export function useUpdateBadges() {
  const pkg = useUpdaterState();
  const core = useCoreUpdateState();
  return { pkg, core, any: pkg.available || core.available };
}
