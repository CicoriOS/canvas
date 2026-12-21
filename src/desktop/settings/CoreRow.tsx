import { useState } from "react";
import { useT } from "../../i18n";
import { useCoreUpdateState } from "../updater";

/**
 * The core's row (ADR 0058): its version, a button that checks GitHub for a newer release, and, once one is known, a button
 * that upgrades. Checking only informs; the upgrade is the user's click (and a confirmation from the shell).
 */
export function CoreRow({ version, disabled }: { version: string; disabled: boolean }) {
  const t = useT();
  const { api, status, available: hasUpdate } = useCoreUpdateState();
  const [error, setError] = useState("");
  const phase = status?.phase ?? "idle";
  const busy = phase === "checking" || phase === "upgrading";
  const currentVersion = status?.current ?? version;
  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const note =
    phase === "available" ? t("set.ui.updateAvailable", { version: status?.latest ?? "?" })
    : phase === "current" ? t("set.ui.upToDate", { version: currentVersion })
    : phase === "error" ? t("set.core.error", { error: status?.error ?? "?" })
    : phase === "checking" ? t("set.core.checking")
    : phase === "upgrading" ? t("set.core.upgrading")
    : "";
  return (
    <div className="set-row" data-core-update={phase}>
      <div className="set-text-col">
        <div className="set-label set-update-title">
          {t("set.row.core")}
          {hasUpdate && <span className="set-update-dot" aria-hidden="true" data-update-badge />}
        </div>
        <div className="set-desc">{currentVersion}</div>
        <div className="set-desc">{t("set.row.core.d")}</div>
        {(note || error) && <div className="set-desc" role="status">{note}{note && error ? ` — ${error}` : error}</div>}
      </div>
      {api && phase !== "unmanaged" && (phase === "available"
        ? <button type="button" className="set-btn" disabled={disabled || busy} onClick={() => void run(() => api.upgrade())}>{t("set.core.upgrade", { version: status?.latest ?? "" })}</button>
        : <button type="button" className="set-btn" disabled={disabled || busy} onClick={() => void run(() => api.check())}>{t("set.row.checkUpdate")}</button>)}
    </div>
  );
}
