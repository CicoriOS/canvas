import type { AssistantMessage, NoticeItem, SafeguardCardItem, ToolCall, Turn } from "../../core/types";
import { t } from "../../i18n";

export interface TurnText {
  kind: "text";
  id: string;
  text: string;
  /** True when the source assistant message also carried at least one tool call. */
  withTool: boolean;
  stopReason?: string;
}

export interface TurnThinking {
  kind: "thinking";
  id: string;
  text: string;
}

export interface TurnCalls {
  kind: "calls";
  id: string;
  calls: ToolCall[];
}

export interface TurnAsk {
  kind: "ask";
  id: string;
  call: ToolCall;
}

export interface TurnSafeguard {
  kind: "safeguard";
  id: string;
  item: SafeguardCardItem;
}

export interface TurnNotice {
  kind: "notice";
  id: string;
  item: NoticeItem;
}

/** One rendered part of a turn, in stream order (ADR 0121). */
export type TurnBlock = TurnText | TurnThinking | TurnCalls | TurnAsk | TurnSafeguard | TurnNotice;

export interface TurnView {
  /** Rendered parts in chronological stream order: process first, final answer last. */
  blocks: TurnBlock[];
  /** All non-ask tool calls in stream order, for live status. */
  calls: ToolCall[];
  /** The last assistant text block (the final answer when one exists). */
  finalTextId?: string;
}

/**
 * Splits a turn for display in stream order (ADR 0121): thinking, text, tool calls, ask,
 * safeguard, and notice blocks appear where they occurred; the final answer is last.
 * Adjacent items of the same kind share the existing component (one box or one chain).
 */
export function viewTurn(turn: Turn, tools: Record<string, ToolCall>): TurnView {
  const blocks: TurnBlock[] = [];
  const calls: ToolCall[] = [];
  let thinkingRuns = 0;

  for (const message of turn.assistant) {
    const withTool = hasTool(message);
    let textRuns = 0;
    let lastTextId: string | undefined;

    for (const item of message.items) {
      if (item.kind === "thinking") {
        const text = item.text.trim();
        if (!text) continue;
        const last = blocks.at(-1);
        if (last?.kind === "thinking") last.text += `\n\n${text}`;
        else blocks.push({ kind: "thinking", id: `${message.id}:thinking:${++thinkingRuns}`, text });
        lastTextId = undefined;
      } else if (item.kind === "text") {
        if (!item.text.trim()) continue;
        const last = blocks.at(-1);
        if (lastTextId && last?.kind === "text" && last.id === lastTextId) {
          last.text += `\n\n${item.text}`;
        } else {
          const id = textRuns++ === 0 ? message.id : `${message.id}:text:${textRuns}`;
          blocks.push({ kind: "text", id, text: item.text, withTool, stopReason: message.stopReason });
          lastTextId = id;
        }
      } else if (item.kind === "tool") {
        const call = tools[item.callId];
        if (!call) continue;
        lastTextId = undefined;
        if (call.name === "ask") {
          blocks.push({ kind: "ask", id: `ask:${call.id}`, call });
        } else {
          calls.push(call);
          const last = blocks.at(-1);
          if (last?.kind === "calls") last.calls.push(call);
          else blocks.push({ kind: "calls", id: `calls:${call.id}`, calls: [call] });
        }
      } else if (item.kind === "safeguard") {
        lastTextId = undefined;
        blocks.push({ kind: "safeguard", id: `safeguard:${item.id}`, item });
      } else if (item.kind === "notice") {
        lastTextId = undefined;
        blocks.push({ kind: "notice", id: `notice:${item.id}`, item });
      }
    }
  }

  const finalText = blocks.findLast((block) => block.kind === "text");
  return { blocks, calls, finalTextId: finalText?.id };
}

function hasTool(message: AssistantMessage): boolean {
  return message.items.some((item) => item.kind === "tool");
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
