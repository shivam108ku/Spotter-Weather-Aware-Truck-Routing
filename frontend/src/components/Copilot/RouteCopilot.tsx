import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AiConnect,
  answeringState,
  runConversation,
  WEB_ACCOUNT_NAMES,
  type ChatMessage,
  type ConnectionState,
} from "@tensorpass/aiconnect";
import {
  ExternalLink,
  Loader2,
  LogOut,
  Send,
  Sparkles,
  Square,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  buildRouteSystemPrompt,
  getSuggestedQuestions,
} from "../../ai/routeContext";
import type { RouteAnalyzeResponse } from "../../types/routing";

interface ChatTurn {
  question: string;
  answer: string;
  failed?: boolean;
}

interface RouteCopilotProps {
  analysis: RouteAnalyzeResponse | null;
  selectedRouteId: string | null;
}

const SITE_KEY = import.meta.env.VITE_TENSORPASS_SITE_KEY?.trim() || undefined;

export function RouteCopilot({ analysis, selectedRouteId }: RouteCopilotProps) {
  const client = useMemo(
    () => new AiConnect(SITE_KEY ? { siteKey: SITE_KEY } : undefined),
    []
  );

  const [connState, setConnState] = useState<ConnectionState>(client.state);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setConnState(client.state);
    return client.subscribe((next) => {
      setConnState(next);
    });
  }, [client]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [turns, busy]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const activeConnection = answeringState(connState);
  const freeLeft =
    connState.status === "noWallet" ? connState.free?.left ?? 0 : 0;
  const canAsk = activeConnection !== null;
  const suggestions = useMemo(
    () => getSuggestedQuestions(analysis),
    [analysis]
  );

  async function sendQuestion(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || busy) return;

    const settled = await client.settledState();
    const target = answeringState(settled);
    if (!target) {
      setError("Connect your AI account or sign in to ask a question.");
      return;
    }

    setError(null);
    setInput("");
    setBusy(true);

    const turnIndex = turns.length;
    setTurns((prev) => [...prev, { question, answer: "" }]);

    const controller = new AbortController();
    abortRef.current = controller;

    const systemPrompt = buildRouteSystemPrompt(analysis, selectedRouteId);
    const history: ChatMessage[] = [{ role: "system", content: systemPrompt }];

    for (const prev of turns) {
      if (prev.failed || !prev.answer) continue;
      history.push({ role: "user", content: prev.question });
      history.push({ role: "assistant", content: prev.answer });
    }
    history.push({ role: "user", content: question });

    try {
      await runConversation({
        session: target.session,
        messages: history,
        signal: controller.signal,
        onText: (delta) => {
          setTurns((prev) =>
            prev.map((item, idx) =>
              idx === turnIndex
                ? { ...item, answer: item.answer + delta }
                : item
            )
          );
        },
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setTurns((prev) =>
          prev.map((item, idx) =>
            idx === turnIndex && !item.answer
              ? { ...item, answer: "(Stopped)", failed: true }
              : item
          )
        );
      } else {
        const message =
          err instanceof Error ? err.message : "Failed to get AI response.";
        setError(message);
        setTurns((prev) =>
          prev.map((item, idx) =>
            idx === turnIndex ? { ...item, failed: true } : item
          )
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendQuestion(input);
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleClear() {
    abortRef.current?.abort();
    setTurns([]);
    setError(null);
  }

  function handleConnectWallet() {
    setError(null);
    void client.connect();
  }

  function handleDisconnect() {
    abortRef.current?.abort();
    setError(null);
    if (connState.status === "connected" && connState.account) {
      void client.signOut();
    } else {
      void client.disconnect();
    }
  }

  const statusLabel = (() => {
    if (connState.status === "connected") {
      return connState.model
        ? `${connState.providerName} · ${connState.model}`
        : connState.providerName;
    }
    if (connState.status === "noWallet" && freeLeft > 0) {
      return `${freeLeft} free ${freeLeft === 1 ? "answer" : "answers"} left`;
    }
    if (connState.status === "connecting" || connState.status === "signingIn") {
      return "Connecting...";
    }
    if (connState.status === "checking") {
      return "Checking AI Wallet...";
    }
    return "Bring your own AI";
  })();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-30 flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#042f3c] hover:bg-[#064557] text-white shadow-xl border border-teal-400/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
        aria-label="Open AI Route Copilot"
      >
        <Sparkles className="w-4 h-4 text-teal-300" />
        <span className="text-xs font-semibold tracking-wide">AI Copilot</span>
        {activeConnection && (
          <span
            className="w-2 h-2 rounded-full bg-emerald-400"
            title="AI Connect ready"
          />
        )}
      </button>
    );
  }

  return (
    <section
      className="fixed bottom-4 right-4 z-30 w-[370px] max-w-[calc(100vw-2rem)] h-[510px] max-h-[calc(100vh-5rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      aria-label="Spotter AI Route Copilot"
    >
      {/* Header */}
      <header className="px-4 py-3 bg-[#042f3c] text-white flex items-center justify-between shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-teal-300 shrink-0" />
            <h2 className="text-sm font-bold leading-none truncate">
              AI Route Copilot
            </h2>
          </div>
          <p className="text-[11px] text-teal-200/90 mt-1 truncate">
            {statusLabel}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {turns.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              title="Clear conversation"
              className="p-1.5 rounded-lg text-teal-100 hover:text-white hover:bg-white/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {connState.status === "connected" && (
            <button
              type="button"
              onClick={handleDisconnect}
              title="Disconnect AI account"
              className="p-1.5 rounded-lg text-teal-100 hover:text-white hover:bg-white/10"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            title="Minimize copilot"
            className="p-1.5 rounded-lg text-teal-100 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Live Context Pill */}
      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 flex items-center justify-between shrink-0">
        <span className="truncate">
          {analysis
            ? `Context: ${analysis.meta.origin.label} → ${analysis.meta.destination.label}`
            : "Context: Analyze routes for live weather data"}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-teal-700 shrink-0 ml-2">
          AI Connect
        </span>
      </div>

      {/* Body */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-white"
      >
        {turns.length === 0 && (
          <div className="space-y-3">
            <div className="rounded-xl bg-teal-50/70 border border-teal-100 p-3 text-xs text-slate-700 leading-relaxed">
              Ask about route risks, wind/snow hazards, or driver briefings.
              Answers run on <strong>your own AI account</strong> via{" "}
              <span className="font-semibold text-[#042f3c]">
                TensorPass AI Connect
              </span>{" "}
              — no API keys stored on Spotter.
            </div>

            {canAsk && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Suggested questions
                </p>
                <div className="flex flex-col gap-1.5">
                  {suggestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendQuestion(q)}
                      disabled={busy}
                      className="text-left text-xs px-3 py-2 rounded-xl border border-slate-200 hover:border-teal-400 hover:bg-teal-50/50 text-slate-700 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {turns.map((turn, idx) => (
          <div key={idx} className="space-y-2">
            <div className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#042f3c] text-white px-3 py-2 text-xs leading-relaxed">
                {turn.question}
              </div>
            </div>
            <div className="flex justify-start">
              <div
                className={`max-w-[92%] rounded-2xl rounded-tl-sm px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                  turn.failed
                    ? "bg-red-50 border border-red-200 text-red-700"
                    : "bg-slate-100 text-slate-800"
                }`}
              >
                {turn.answer || (
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Thinking...
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-xs"
          >
            {error}
          </div>
        )}

        {connState.status === "error" && !error && (
          <div
            role="alert"
            className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 text-xs"
          >
            {connState.message}
          </div>
        )}
      </div>

      {/* Footer: Composer or Connect Prompt */}
      <div className="p-3 border-t border-slate-200 bg-slate-50 shrink-0">
        {canAsk || busy ? (
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
              placeholder="Ask about this route..."
              aria-label="Ask AI Route Copilot"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            {busy ? (
              <button
                type="button"
                onClick={handleStop}
                title="Stop generating"
                className="p-2 rounded-xl bg-slate-700 hover:bg-slate-800 text-white shrink-0"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                title="Send question"
                className="p-2 rounded-xl bg-[#042f3c] hover:bg-[#064557] disabled:opacity-40 text-white shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </form>
        ) : (
          <div className="space-y-2">
            {connState.status === "disconnected" ||
            connState.status === "error" ? (
              <button
                type="button"
                onClick={handleConnectWallet}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#042f3c] hover:bg-[#064557] text-white text-xs font-semibold"
              >
                <Wallet className="w-4 h-4 text-teal-300" />
                Connect AI Wallet
              </button>
            ) : null}

            {connState.status === "noWallet" && (
              <div className="space-y-1.5">
                <a
                  href={client.installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#042f3c] hover:bg-[#064557] text-white text-xs font-semibold"
                >
                  <Wallet className="w-3.5 h-3.5 text-teal-300" />
                  Install AI Wallet Extension
                  <ExternalLink className="w-3 h-3 opacity-80" />
                </a>

                {client.webAccounts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {client.webAccounts.map((account) => (
                      <button
                        key={account}
                        type="button"
                        onClick={() => void client.signIn(account)}
                        className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700"
                      >
                        Sign in: {WEB_ACCOUNT_NAMES[account]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(connState.status === "checking" ||
              connState.status === "connecting" ||
              connState.status === "signingIn") && (
              <div className="flex items-center justify-center gap-2 py-1.5 text-xs text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                {statusLabel}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
