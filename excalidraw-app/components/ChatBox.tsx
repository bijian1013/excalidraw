/**
 * AI Builder (Lesson 2) — the agent chat box on the whiteboard.
 *
 * Talks to `/api/chat`, which is an MCP client of our own `/api/mcp` plus a
 * chat model: the model decides which board tools to call, the server
 * executes them, and the board updates within a second (McpBoardSync polls
 * /api/board). The tool list called during a turn is shown as pills.
 *
 * Security: the endpoint fails closed — it needs CHAT_PASSWORD (kept in
 * localStorage after the user types it once; it gates the model's credit,
 * not any secret). The browser sends only user/assistant text; the system
 * prompt and tool messages are built server-side.
 */
import { useCallback, useEffect, useRef, useState } from "react";

const PASSWORD_KEY = "mcp_chat_password";

interface ToolCallRecord {
  name: string;
  ok: boolean;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** tool names called in this turn (assistant messages only) */
  tools?: ToolCallRecord[];
  error?: boolean;
}

const panelStyle: React.CSSProperties = {
  position: "fixed",
  right: 16,
  bottom: 88,
  width: 340,
  maxHeight: "60vh",
  display: "flex",
  flexDirection: "column",
  background: "rgba(255, 255, 255, 0.97)",
  border: "1px solid #ced4da",
  borderRadius: 12,
  boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
  zIndex: 999,
  overflow: "hidden",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 12px",
  background: "#f1f3f5",
  borderBottom: "1px solid #e9ecef",
  fontSize: 13,
  fontWeight: 600,
  color: "#343a40",
  cursor: "pointer",
  userSelect: "none",
};

const listStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: "10px 12px",
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const inputRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 6,
  padding: 8,
  borderTop: "1px solid #e9ecef",
  background: "#f8f9fa",
};

const bubble = (mine: boolean): React.CSSProperties => ({
  maxWidth: "88%",
  padding: "6px 10px",
  borderRadius: 10,
  fontSize: 13,
  lineHeight: 1.45,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  alignSelf: mine ? "flex-end" : "flex-start",
  background: mine ? "#d0ebff" : "#f1f3f5",
  color: "#212529",
});

const pillStyle: React.CSSProperties = {
  alignSelf: "flex-start",
  fontSize: 11,
  padding: "2px 8px",
  borderRadius: 8,
  background: "#e7f5ff",
  color: "#1864ab",
  border: "1px solid #a5d8ff",
  fontFamily: "monospace",
};

const pillErrStyle: React.CSSProperties = {
  ...pillStyle,
  background: "#fff5f5",
  color: "#c92a2a",
  border: "1px solid #ffc9c9",
};

const textInputStyle: React.CSSProperties = {
  flex: 1,
  border: "1px solid #ced4da",
  borderRadius: 8,
  padding: "6px 10px",
  fontSize: 13,
  outline: "none",
};

export const ChatBox = () => {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState<string>(
    () => window.localStorage.getItem(PASSWORD_KEY) ?? "",
  );
  const [passwordDraft, setPasswordDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, password]);

  const savePassword = useCallback(() => {
    const pw = passwordDraft.trim();
    if (!pw) return;
    window.localStorage.setItem(PASSWORD_KEY, pw);
    setPassword(pw);
    setPasswordDraft("");
  }, [passwordDraft]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || busy || !password) {
      if (!password) setOpen(true);
      return;
    }
    setInput("");
    setBusy(true);
    const outgoing: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(outgoing);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-chat-password": password,
        },
        body: JSON.stringify({
          // only user/assistant text; the server builds the rest
          messages: outgoing.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        toolsCalled?: ToolCallRecord[];
        error?: string;
      };
      if (res.status === 401) {
        // wrong password — forget it and ask again
        window.localStorage.removeItem(PASSWORD_KEY);
        setPassword("");
        setMessages([
          ...outgoing,
          {
            role: "assistant",
            content: "口令不对，请重新输入。",
            error: true,
          },
        ]);
        return;
      }
      if (!res.ok) {
        setMessages([
          ...outgoing,
          {
            role: "assistant",
            content: data.error ?? `请求失败（${res.status}）`,
            error: true,
          },
        ]);
        return;
      }
      setMessages([
        ...outgoing,
        {
          role: "assistant",
          content: data.reply ?? "",
          tools: data.toolsCalled ?? [],
        },
      ]);
    } catch (e) {
      setMessages([
        ...outgoing,
        { role: "assistant", content: `网络错误：${String(e)}`, error: true },
      ]);
    } finally {
      setBusy(false);
    }
  }, [input, busy, password, messages]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          position: "fixed",
          right: 16,
          bottom: 88,
          zIndex: 999,
          padding: "8px 14px",
          borderRadius: 999,
          border: "1px solid #1971c2",
          background: "#1971c2",
          color: "#fff",
          fontSize: 13,
          fontWeight: 600,
          cursor: "pointer",
          boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
        }}
      >
        AI 助手
      </button>
    );
  }

  return (
    <div style={panelStyle}>
      <div
        style={headerStyle}
        onClick={() => setOpen(false)}
        title="收起"
        role="button"
      >
        <span>AI 助手</span>
        <span
          title="修改口令"
          onClick={(e) => {
            e.stopPropagation();
            window.localStorage.removeItem(PASSWORD_KEY);
            setPassword("");
          }}
          style={{ cursor: "pointer", padding: "0 4px" }}
          role="button"
        >
          🔒
        </span>
      </div>

      {!password ? (
        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 13, color: "#495057" }}>
            输入对话框口令（CHAT_PASSWORD）：
          </div>
          <input
            type="password"
            value={passwordDraft}
            onChange={(e) => setPasswordDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") savePassword();
            }}
            style={textInputStyle}
            autoFocus
          />
          <button type="button" onClick={savePassword} style={{ ...buttonStyle }}>
            保存
          </button>
        </div>
      ) : (
        <>
          <div ref={listRef} style={listStyle}>
            {messages.length === 0 && (
              <div style={{ fontSize: 12, color: "#868e96", padding: 4 }}>
                试试：「把 agent 的三个部件写到白板上并排好版」
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {m.tools && m.tools.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {m.tools.map((t, j) => (
                      <span key={j} style={t.ok ? pillStyle : pillErrStyle}>
                        {t.name}
                      </span>
                    ))}
                  </div>
                )}
                {m.content && (
                  <div
                    style={
                      m.error
                        ? { ...bubble(false), background: "#fff5f5", color: "#c92a2a" }
                        : bubble(m.role === "user")
                    }
                  >
                    {m.content}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div style={{ ...bubble(false), color: "#868e96" }}>思考中…</div>
            )}
          </div>
          <div style={inputRowStyle}>
            <input
              style={textInputStyle}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void send();
              }}
              placeholder={busy ? "处理中…" : "想让 AI 在白板上写什么？"}
              disabled={busy}
            />
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy || !input.trim()}
              style={{ ...buttonStyle, opacity: busy ? 0.5 : 1 }}
            >
              发送
            </button>
          </div>
        </>
      )}
    </div>
  );
};

const buttonStyle: React.CSSProperties = {
  border: "1px solid #1971c2",
  background: "#1971c2",
  color: "#fff",
  borderRadius: 8,
  padding: "6px 12px",
  fontSize: 13,
  cursor: "pointer",
};
