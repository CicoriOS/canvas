import type { NoticeItem, SafeguardCardItem, ToolCall, Turn } from "../../core/types";
import { t } from "../../i18n";

export interface TurnText {
  id: string;
  text: string;
  /** True when the source assistant message also carried at least one tool call. */
  withTool: boolean;
  stopReason?: string;
}

export interface TurnView {
  /** All assistant text blocks in stream order, including text accompanying tool calls. */
  texts: TurnText[];
  /** Combined non-empty thinking content received for the turn, omitted when absent. */
  thinking?: string;
  /** Non-ask tool calls in stream order, shown inside the default-collapsed tool section. */
  calls: ToolCall[];
  /** Ask calls stay directly visible outside the collapsed tool list. */
  asks: ToolCall[];
  /** Safeguard security audit or local redaction cards (ADR 0059). */
  safeguards: SafeguardCardItem[];
  /** Text the harness gave the model (a reminder, an injected rule): independent folded cards. */
  notices: NoticeItem[];
}

/**
 * Splits a turn for display (ADR 0112): all model text first in order (including tool-associated text),
 * a single container of actual non-empty thinking, then collapsible tool calls, with ask, safeguard,
 * and notice cards kept separate and directly visible.
 */
export function viewTurn(turn: Turn, tools: Record<string, ToolCall>): TurnView {
  const texts: TurnText[] = [];
  const thinkingParts: string[] = [];
  const calls: ToolCall[] = [];
  const asks: ToolCall[] = [];
  const safeguards: SafeguardCardItem[] = [];
  const notices: NoticeItem[] = [];
  for (const m of turn.assistant) {
    const withTool = m.items.some((i) => i.kind === "tool");
    const msgTexts: string[] = [];
    for (const item of m.items) {
      if (item.kind === "tool") {
        const call = tools[item.callId];
        if (!call) continue;
        if (call.name === "ask") asks.push(call);
        else calls.push(call);
      } else if (item.kind === "safeguard") {
        safeguards.push(item);
      } else if (item.kind === "notice") {
        notices.push(item);
      } else if (item.kind === "thinking") {
        const trimmed = item.text.trim();
        if (trimmed) thinkingParts.push(trimmed);
      } else if (item.text.trim()) {
        msgTexts.push(item.text);
      }
    }
    if (msgTexts.length) {
      texts.push({ id: m.id, text: msgTexts.join("\n\n"), withTool, stopReason: m.stopReason });
    }
  }
  const thinking = thinkingParts.length ? thinkingParts.join("\n\n") : undefined;
  return { texts, thinking, calls, asks, safeguards, notices };
}

/** Returns up to the latest `maxLines` non-empty lines for the default thinking preview. */
export function thinkingPreview(text: string, maxLines = 3): { preview: string; truncated: boolean } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const preview = lines.slice(-maxLines).join("\n");
  return { preview, truncated: lines.length > maxLines };
}

/** Names of a call run: `read ×3、bash`. */
export function callNames(calls: ToolCall[]): string {
  const counts = new Map<string, number>();
  for (const c of calls) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  return [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(t("sep.list"));
}
