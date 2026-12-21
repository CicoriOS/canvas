import { expect, test } from "vitest";
import type { ToolCall, Turn } from "../../core/types";
import { getLocale, setLocale } from "../../i18n";
import { callNames, thinkingPreview, viewTurn } from "./process";

const call = (id: string, name: string): ToolCall => ({ id, name, args: {}, status: "ok" });

test("ask calls are separated from collapsible tool calls", () => {
  const tools = { a: call("a", "read"), q: call("q", "ask"), b: call("b", "bash") };
  const turn: Turn = { id: "t", user: { text: "x" }, state: "done", startedAt: 0, assistant: [{ id: "m", items: [{ kind: "tool", callId: "a" }, { kind: "tool", callId: "q" }, { kind: "tool", callId: "b" }] }] };
  const v = viewTurn(turn, tools);
  expect(v.calls.map((c) => c.id)).toEqual(["a", "b"]);
  expect(v.asks.map((c) => c.id)).toEqual(["q"]);
});

test("keeps all non-empty text in order, combines actual thinking, and separates cards", () => {
  const tools = { a: call("a", "read"), b: call("b", "read"), c: call("c", "bash") };
  const turn: Turn = {
    id: "t", user: { text: "x" }, state: "done", startedAt: 0,
    assistant: [
      { id: "m1", items: [{ kind: "thinking", text: "想一" }, { kind: "text", text: "先看看" }, { kind: "tool", callId: "a" }, { kind: "tool", callId: "b" }] },
      { id: "m2", items: [{ kind: "thinking", text: "   \n  " }, { kind: "tool", callId: "c" }] },
      { id: "m-sg", items: [{ kind: "safeguard", id: "sg1", cardKind: "audit", outcome: "approved", toolName: "read", reason: "ok", triggerReasons: [], commandPreview: "", text: "" }] },
      { id: "m-nt", items: [{ kind: "notice", id: "n1", tone: "reminder", text: "rem" }] },
      { id: "m3", items: [{ kind: "thinking", text: "想二" }, { kind: "text", text: "完成" }] },
    ],
  };
  const v = viewTurn(turn, tools);
  expect(v.texts).toEqual([
    { id: "m1", text: "先看看", withTool: true, stopReason: undefined },
    { id: "m3", text: "完成", withTool: false, stopReason: undefined },
  ]);
  expect(v.thinking).toBe("想一\n\n想二");
  expect(v.calls.map((c) => c.id)).toEqual(["a", "b", "c"]);
  expect(v.safeguards.map((s) => s.id)).toEqual(["sg1"]);
  expect(v.notices.map((n) => n.id)).toEqual(["n1"]);
  const prev = getLocale();
  setLocale("zh");
  try {
    expect(callNames([tools.a, tools.b, tools.c])).toBe("read ×2、bash");
    setLocale("en");
    expect(callNames([tools.a, tools.b, tools.c])).toBe("read ×2, bash");
  } finally {
    setLocale(prev);
  }
});

test("omits empty thinking and previews up to the latest three non-empty lines", () => {
  const empty: Turn = {
    id: "t-empty", user: { text: "x" }, state: "done", startedAt: 0,
    assistant: [{ id: "m", items: [{ kind: "thinking", text: " \n\t " }, { kind: "text", text: "答复" }] }],
  };
  expect(viewTurn(empty, {}).thinking).toBeUndefined();

  expect(thinkingPreview("l1\n\nl2\nl3\r\nl4\n", 3)).toEqual({ preview: "l2\nl3\nl4", truncated: true });
  expect(thinkingPreview("only\ntwo", 3)).toEqual({ preview: "only\ntwo", truncated: false });
  expect(thinkingPreview("想一\n\n想二", 3)).toEqual({ preview: "想一\n想二", truncated: false });
  expect(thinkingPreview("l1\r\nl2", 3)).toEqual({ preview: "l1\nl2", truncated: false });
});
