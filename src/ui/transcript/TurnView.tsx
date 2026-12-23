import { lazy, memo, Suspense, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RingState, ToolCall, Turn } from "../../core/types";
import { streamReportContext } from "../../desktop/report";
import { useActions, useClientState, useReadOnly } from "../client-context";
import { desktop } from "../desktop";
import { useLink } from "../link-context";
import { compactModeName, useCompactBusy } from "../CompactButton";
import { getCompactMode, useCompactMode } from "../compact-mode";
import { CheckIcon, CompactIcon, CopyIcon, ForkIcon } from "../icons";
import { Ring } from "../ring";
import { ImageZoom } from "../image-preview";
import { Markdown, UserMessageMarkdown } from "./Markdown";
import { callNames, thinkingPreview, viewTurn } from "./process";
import { CompactionNote } from "./CompactionNote";
import { NoticeCard } from "./NoticeCard";
import { SafeguardCard } from "./SafeguardCard";
import { useInSubagent, useRunScope } from "./scope";
import { AskCard } from "./tools/AskCard";
import { ToolCard } from "./tools/ToolCard";
import { useT } from "../../i18n";

const StreamReportButton = import.meta.env.MODE === "connect" ? undefined : lazy(() => import("../../desktop/StreamReportButton").then((m) => ({ default: m.StreamReportButton })));

function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea"); // clipboard API needs a secure context; fall back for plain http
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <button type="button" className="act-btn" title={done ? t("common.copied") : t("common.copy")} aria-label={t("common.copy")} onClick={copy}>
      {done ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}

/** After a round of work the context may be worth shrinking: runs the compaction mode used last (the one picked in the usage panel). */
function CompactTurnButton() {
  const t = useT();
  const actions = useActions();
  const mode = useCompactMode();
  const busy = useCompactBusy();
  const title = t("compact.turn", { mode: compactModeName(mode) });
  return (
    <button type="button" className="act-btn" title={title} aria-label={title} disabled={busy} onClick={() => void actions.compact(getCompactMode())}>
      <CompactIcon />
    </button>
  );
}

function Fold({ className, summary, children }: { className: string; summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className={className} open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

function ThinkingBox({ text, active }: { text: string; active: boolean }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const { preview, truncated } = useMemo(() => thinkingPreview(text, 3), [text]);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || expanded) return;
    // A bottom-aligned flex child overflows above its parent, not into scrollHeight.
    const inner = el.firstElementChild;
    if (!inner || truncated) return;
    const measure = () => setClipped(inner.clientHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [truncated, expanded]);
  const canExpand = truncated || clipped;
  return (
    <div className="think-box">
      <div className="think-head">
        <span className="cs">{active ? t("turn.thinkingNow") : t("turn.thought")}</span>
        {canExpand && (
          <button type="button" className="think-toggle" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? t("turn.thinkingCollapse") : t("turn.thinkingExpand")}
          </button>
        )}
      </div>
      <div ref={bodyRef} className={expanded ? "think-body" : "think-body preview"}>
        <div className="think-text">{expanded ? text : preview}</div>
      </div>
    </div>
  );
}

function CallChain({ calls }: { calls: ToolCall[] }) {
  const t = useT();
  const { streaming } = useRunScope();
  const running = calls.filter((c) => c.status === "running");
  const text = running.length && streaming ? t("turn.running", { names: callNames(running) }) : t("turn.used", { names: callNames(calls) });
  return (
    <Fold className="chain" summary={<span className="cs">{text}</span>}>
      <div className="cards">
        {calls.map((c) => (
          <ToolCard key={c.id} call={c} />
        ))}
      </div>
    </Fold>
  );
}

function sameTurnTools(
  prev: { turn: Turn; index: number; isLast: boolean; tools: Record<string, ToolCall> },
  next: { turn: Turn; index: number; isLast: boolean; tools: Record<string, ToolCall> },
): boolean {
  if (prev.turn !== next.turn || prev.index !== next.index || prev.isLast !== next.isLast) return false;
  if (prev.tools === next.tools) return true;
  for (const m of next.turn.assistant) {
    for (const item of m.items) {
      if (item.kind === "tool" && prev.tools[item.callId] !== next.tools[item.callId]) return false;
    }
  }
  return true;
}

export const TurnView = memo(function TurnView({ turn, index, isLast, tools }: { turn: Turn; index: number; isLast: boolean; tools: Record<string, ToolCall> }) {
  const t = useT();
  const actions = useActions();
  const inSubagent = useInSubagent();
  const readOnly = useReadOnly() || inSubagent;
  const mainRun = useClientState((s) => (isLast && !inSubagent && turn !== s.autoPreview ? s.run : undefined));
  const { streaming, level } = useRunScope();
  const view = useMemo(() => viewTurn(turn, tools), [turn, tools]);

  const live = turn.state === "running";
  const hasContent = view.blocks.length > 0;
  const interrupted = turn.state === "interrupted" || turn.state === "failed";
  const lastMessage = turn.assistant.at(-1);
  const errorText = lastMessage?.stopReason === "error" && lastMessage.errorMessage ? lastMessage.errorMessage : turn.errorText;
  const remote = useLink();
  const reportContext = !remote && !readOnly && interrupted && desktop?.report && StreamReportButton ? streamReportContext(errorText) : undefined;
  const showAssistant = live || turn.assistant.length > 0 || !!errorText;
  const canFork = !streaming && turn.state === "done" && turn.assistant.length > 0;
  const userImages = (turn.user.images ?? []).map((image, i) => ({
    src: `data:${image.mimeType};base64,${image.data}`,
    mimeType: image.mimeType,
    title: t("preview.image", { n: i + 1 }),
  }));

  const turnCalls = view.calls;
  const runningCalls = useMemo(() => turnCalls.filter((c) => c.status === "running"), [turnCalls]);

  // Subagent transcripts are polled. Their results have no live frame in the main client's ring state.
  const watchPolledTools = inSubagent && isLast;
  const prevTurnId = useRef(turn.id);
  const prevStatuses = useRef<Map<string, ToolCall["status"]> | undefined>(undefined);
  const wasLive = useRef(live);
  const [flash, setFlash] = useState<{ state: "ok" | "fail"; until: number }>();
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  useEffect(() => {
    if (!watchPolledTools) return;
    if (prevTurnId.current !== turn.id) {
      prevTurnId.current = turn.id;
      wasLive.current = live;
      prevStatuses.current = live ? new Map(turnCalls.map((c) => [c.id, c.status])) : undefined;
      clearTimeout(flashTimer.current);
      setFlash(undefined);
      return;
    }
    if (live) wasLive.current = true;
    if (!live && !wasLive.current) {
      prevStatuses.current = undefined;
      return;
    }
    if (!prevStatuses.current) {
      prevStatuses.current = new Map(turnCalls.map((c) => [c.id, c.status]));
      return;
    }
    let endedOk = false;
    let endedFail = false;
    for (const c of turnCalls) {
      const prev = prevStatuses.current.get(c.id);
      prevStatuses.current.set(c.id, c.status);
      if (prev === "running" || prev === undefined) {
        if (c.status === "fail") endedFail = true;
        else if (c.status === "ok") endedOk = true;
      }
    }
    if (!live) {
      wasLive.current = false;
      prevStatuses.current = undefined;
    }
    if (!endedFail && !endedOk) return;
    const now = Date.now();
    setFlash((cur) => {
      if (!endedFail && cur?.state === "fail" && now < cur.until) return cur;
      const nextState: "ok" | "fail" = endedFail ? "fail" : "ok";
      const duration = endedFail ? 1400 : 1000;
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => {
        setFlash(undefined);
      }, duration);
      return { state: nextState, until: now + duration };
    });
  }, [watchPolledTools, turn.id, live, turnCalls]);

  const polledPulse = watchPolledTools ? flash : undefined;
  let ledState: RingState;
  if (turn.state === "failed") ledState = "fail";
  else if (turn.state === "interrupted") ledState = "stop";
  else if (turn.state === "done") ledState = "done";
  else ledState = mainRun?.state ?? polledPulse?.state ?? (runningCalls.length ? "tool" : "work");
  const ledSpin = live && (mainRun?.pulse === true || !!polledPulse);

  return (
    <>
      {turn.compaction && <CompactionNote mark={turn.compaction} />}
      {(turn.user.text || !!turn.user.images?.length) && (
        <div className="msg user">
          <div className="bubble" dir="auto">
            {turn.user.images?.map((im, i) => (
              <ImageZoom key={i} items={userImages} index={i} className="att-zoom">
                <img className="att" alt="" src={`data:${im.mimeType};base64,${im.data}`} />
              </ImageZoom>
            ))}
            <UserMessageMarkdown text={turn.user.text} />
          </div>
          {!readOnly && interrupted && hasContent && (
            <button type="button" className="edit-btn" onClick={() => actions.restoreDraft(turn.user.text)}>
              {t("turn.edit")}
            </button>
          )}
        </div>
      )}
      {showAssistant && (
        <div className="msg asst">
          <div className="gutter">
            <Ring state={ledState} level={level} spin={ledSpin} />
          </div>
          <div className="body">
            {view.blocks.map((block, i) => {
              if (block.kind === "thinking") {
                return (
                  <ThinkingBox
                    key={block.id}
                    text={block.text}
                    active={live && ledState === "think" && i === view.blocks.length - 1}
                  />
                );
              }
              if (block.kind === "calls") return <CallChain key={block.id} calls={block.calls} />;
              if (block.kind === "ask") return <AskCard key={block.id} call={block.call} live={live} />;
              if (block.kind === "safeguard") return <SafeguardCard key={block.id} item={block.item} />;
              if (block.kind === "notice") return <NoticeCard key={block.id} item={block.item} />;
              const finished = !live || !!block.stopReason;
              const last = block.id === view.finalTextId;
              const showActions = finished && (!block.withTool || (last && !live));
              return (
                <div key={block.id} className="asst-text" dir="auto">
                  <Markdown text={block.text} />
                  {showActions && (
                    <div className="actions">
                      <CopyButton text={block.text} />
                      {last && canFork && !readOnly && (
                        <button type="button" className="act-btn" title={t("turn.fork")} aria-label={t("turn.fork")} onClick={() => actions.fork(index)}>
                          <ForkIcon />
                        </button>
                      )}
                      {last && isLast && canFork && !readOnly && <CompactTurnButton />}
                    </div>
                  )}
                </div>
              );
            })}
            {errorText && <div className={reportContext ? "errline errline-report" : "errline"}>
              <span>{errorText}</span>
              {reportContext && desktop?.report && StreamReportButton && <Suspense fallback={null}>
                <StreamReportButton report={desktop.report} context={reportContext} />
              </Suspense>}
            </div>}
          </div>
        </div>
      )}
    </>
  );
}, sameTurnTools);
