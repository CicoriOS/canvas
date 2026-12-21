import { useLayoutEffect } from "react";
import { useClientState } from "../ui/client-context";
import { baseName, plainTitle } from "../ui/format";
import type { ShellChildTarget } from "./protocol";
import { useShellOpenChild } from "./shell";
import { desktop } from "../ui/desktop";
import { canvasName, setCanvasRegion } from "../i18n";

/** What only the desktop app does while the conversation view is up: the window title and notification clicks (ADR 0046 §5). Renders nothing. */
export default function DesktopEffects({
  device,
  onOpenSession,
  onOpenTarget,
}: {
  device?: string;
  onOpenSession?: (sessionPath: string, cwd: string) => void;
  onOpenTarget?: (target: ShellChildTarget) => boolean;
} = {}): null {
  const title = useClientState((s) => {
    const workspace = s.workspaces.find((w) => w.cwd === s.activeCwd);
    const saved = s.sessionFile && workspace?.sessions.find((row) => row.path === s.sessionFile);
    const child = s.children.find((row) => row.id === s.childId);
    const name = plainTitle((saved && saved.title) || child?.title || "");
    return name || (s.activeCwd ? baseName(s.activeCwd.replaceAll("\\", "/")) : "");
  });
  useShellOpenChild(onOpenSession, onOpenTarget);
  const mainland = useClientState((s) => s.account?.isChinaMainland === true);
  useLayoutEffect(() => {
    setCanvasRegion(mainland);
    desktop?.shell?.setMainland?.(mainland);
    return () => {
      setCanvasRegion(false);
      desktop?.shell?.setMainland?.(false);
    };
  }, [mainland]);
  useLayoutEffect(() => {
    document.title = [canvasName(), device, title].filter(Boolean).join(" - ");
    document.documentElement.toggleAttribute("data-mainland", mainland);
    return () => {
      document.documentElement.removeAttribute("data-mainland");
      document.title = "Cicori Canvas";
    };
  }, [title, device, mainland]);
  return null;
}
