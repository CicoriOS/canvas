import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { canvasName, useT } from "../../i18n";
import { desktop } from "../../ui/desktop";
import { alertLabels, playAlert, readAlerts, saveAlerts, watchAlerts, type AlertKind } from "../alerts";
import { Segments } from "./controls";

export default function NotificationPanel() {
  const t = useT();
  const [prefs, setPrefs] = useState(readAlerts);
  const [error, setError] = useState("");
  useEffect(() => watchAlerts(() => setPrefs(readAlerts())), []);
  const change = (patch: Partial<typeof prefs>) => {
    const next = { ...readAlerts(), ...patch };
    try {
      saveAlerts(next);
      setPrefs(next);
      setError("");
    } catch {
      setError(t("set.ui.notifySaveError"));
    }
  };
  const toggle = (label: string, checked: boolean, click: () => void, disabled = false) => (
    <button type="button" className="sw" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={click}><i /></button>
  );
  const banner = t("set.opt.notice");
  const sound = t("set.ui.sound");
  const eventToggle = (kind: AlertKind, channel: "sound" | "banner") => {
    const field = channel === "sound" ? "mutedSounds" : "mutedBanners";
    const muted = prefs[field];
    const on = !muted.includes(kind);
    return toggle(`${t(alertLabels[kind])} · ${channel === "sound" ? sound : banner}`, on, () => {
      change({ [field]: on ? [...muted, kind] : muted.filter((k) => k !== kind) });
    }, !prefs[channel]);
  };

  return <>
    <section className="set-rows">
      <div className="set-row">
        <div className="set-text-col"><div className="set-label">{banner}</div><div className="set-desc">{t("set.row.notify.d")}</div></div>
        {toggle(banner, prefs.banner, () => change({ banner: !prefs.banner }))}
      </div>
      <div className="set-row">
        <div className="set-text-col"><div className="set-label">{sound}</div><div className="set-desc">{t("set.ui.sound.d")}</div></div>
        {toggle(sound, prefs.sound, () => change({ sound: !prefs.sound }))}
      </div>
      <div className="set-row">
        <span className="set-text-col set-label">{t("set.ui.tone")}</span>
        <Segments options={["set.opt.flute", "set.opt.piano"]}
          label={t("set.ui.tone")} value={`set.opt.${prefs.tone}`}
          onChange={(v) => change({ tone: v === "set.opt.piano" ? "piano" : "flute" })} />
      </div>
      <label className="set-row">
        <span className="set-text-col set-label">{t("set.ui.volume")}</span>
        <input className="alert-volume" type="range" min="0" max="100" value={prefs.volume}
          onChange={(e) => change({ volume: e.currentTarget.valueAsNumber })} />
        <output className="set-num">{prefs.volume}%</output>
      </label>
    </section>
    <section className="set-section">
      <div className="alert-grid set-sec"><span>{t("set.sec.types")}</span><span>{banner}</span><span>{sound}</span><span>{t("set.ui.listen")}</span></div>
      <div className="set-rows">
        {(Object.keys(alertLabels) as AlertKind[]).map((kind) => {
          const label = t(alertLabels[kind]);
          return <div key={kind} className="set-row alert-grid">
            <span className="set-label">{label}</span>
            {eventToggle(kind, "banner")}
            {eventToggle(kind, "sound")}
            <button type="button" className="icon" aria-label={`${t("set.ui.listen")} · ${label}`} disabled={!prefs.volume}
              onClick={() => {
                setError("");
                void playAlert(kind, prefs).catch((e) => { if (e.name !== "AbortError") setError(t("set.ui.soundError")); });
              }}><Play size={16} /></button>
          </div>;
        })}
      </div>
    </section>
    <div className="set-row">
      <div className="set-text-col"><div className="set-label">{t("set.row.notifyTest")}</div><div className="set-desc">{t("set.row.notifyTest.d")}</div></div>
      <button type="button" className="set-btn" disabled={!desktop?.shell?.notifyAttention} onClick={sendTest}>{t("set.opt.sendTest")}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </>;

  function sendTest() {
    desktop?.shell?.notifyAttention?.({ title: canvasName(), body: t("set.row.notifyTest") });
  }
}
