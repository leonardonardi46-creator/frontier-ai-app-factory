"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, LoaderCircle, Plus, Sparkles } from "lucide-react";

type ChatMessage = { role: "user" | "assistant"; content: string; mode?: "chat" | "build" };

export default function CopilotHome() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("conversation");
    if (!id) {
      setLoadingHistory(false);
      return;
    }
    fetch("/api/ai/conversations", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Impossibile caricare la cronologia.");
        return response.json() as Promise<{ conversations?: Array<{ id: string; messages: ChatMessage[] }> }>;
      })
      .then((data) => {
        const saved = data.conversations?.find((item) => item.id === id);
        if (!saved) throw new Error("Questa conversazione non è disponibile.");
        setConversationId(saved.id);
        setMessages(saved.messages);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Errore nel caricamento della cronologia."))
      .finally(() => setLoadingHistory(false));
  }, []);

  function newConversation() {
    setConversationId("");
    setMessages([]);
    setPrompt("");
    setError("");
    router.replace("/copilot");
  }

  async function sendToCopilot(event: FormEvent) {
    event.preventDefault();
    const message = prompt.trim();
    if (!message || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/ai/copilot", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversationId: conversationId || undefined }),
      });
      const result = await response.json().catch(() => ({})) as {
        intent?: "chat" | "build"; conversationId?: string; projectId?: string; message?: string; error?: string;
      };
      if (!response.ok || !result.conversationId || !result.message || !result.intent) {
        throw new Error(result.error || `Copilot non disponibile (${response.status})`);
      }
      if (result.intent === "build" && result.projectId) {
        router.push(`/projects/${result.projectId}`);
        return;
      }
      setConversationId(result.conversationId);
      setMessages((previous) => [
        ...previous,
        { role: "user", content: message, mode: "chat" },
        { role: "assistant", content: result.message!, mode: "chat" },
      ]);
      router.replace(`/copilot?conversation=${result.conversationId}`);
      setPrompt("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Non è stato possibile inviare il messaggio.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="frontier-app-shell flex h-[100dvh] flex-col overflow-hidden bg-[#080d18] text-[#edf2ed]">
      <header className="z-20 flex shrink-0 items-center justify-between border-b border-white/[.08] bg-[#0b1425] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#62e9f4] to-[#8b5cf6] text-[#08111c]"><Sparkles size={18} /></span>
          <div><p className="text-sm font-semibold tracking-wide">FRONTIER COPILOT</p><p className="text-[10px] text-[#91a5c2]">Un'unica chat per parlare e creare applicazioni</p></div>
        </div>
        {conversationId && <button type="button" onClick={newConversation} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-[#b8c7dc] hover:bg-white/5"><Plus size={14} /> Nuova chat</button>}
      </header>

      <section className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 py-8 sm:px-8">
        <div className="w-full max-w-3xl">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-[#62e9f4]/20 bg-[#10283a] text-[#62e9f4] shadow-[0_0_70px_rgba(98,233,244,.10)]"><Sparkles size={25} /></div>
          <p className="mt-5 text-center text-[10px] font-bold uppercase tracking-[.22em] text-[#62e9f4]">FRONTIER AI WORKSPACE</p>
          <h1 className="mt-3 text-center text-3xl font-semibold tracking-[-.05em] sm:text-5xl">Di cosa hai bisogno?</h1>
          <p className="mx-auto mt-3 max-w-lg text-center text-sm leading-6 text-[#91a5c2]">Fai una domanda o descrivi un'app da creare o modificare. Copilot riconosce automaticamente la richiesta: non devi scegliere tra Chat e Builder.</p>

          {messages.length > 0 && (
            <div className="mt-8 space-y-4" aria-label="Cronologia conversazione">
              {messages.map((item, index) => (
                <div key={index} className={`flex ${item.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${item.role === "user" ? "bg-[#16465b] text-white" : "border border-white/10 bg-[#101a2d] text-[#dce7f5]"}`}>{item.content}</div>
                </div>
              ))}
            </div>
          )}
          {loadingHistory && <p className="mt-6 text-center text-xs text-[#8293aa]">Ripristino della conversazione…</p>}

          <form onSubmit={sendToCopilot} className="mt-8 rounded-2xl border border-[#263650] bg-[#101a2d] p-3 shadow-[0_24px_80px_rgba(0,0,0,.25)] sm:p-5">
            <label htmlFor="frontier-copilot-prompt" className="sr-only">Messaggio per FRONTIER Copilot</label>
            <textarea id="frontier-copilot-prompt" required value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={8000} rows={4} placeholder="Scrivi un messaggio… chiedi qualcosa o descrivi l’app che vuoi realizzare." className="w-full resize-y rounded-xl border border-[#344560] bg-[#0b1425] px-3 py-3 text-sm leading-6 text-white outline-none placeholder:text-[#65758d] focus:border-[#62e9f4]/60" />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[10px] text-[#71839e]">Un solo Copilot · Chat, codice e progetti</p>
              <span className="text-[10px] tabular-nums text-[#71839e]">{prompt.length}/8000</span>
            </div>
            {error && <p role="alert" className="mt-3 rounded-lg border border-red-400/20 bg-red-400/[.07] px-3 py-2 text-xs text-red-200">{error}</p>}
            <button type="submit" disabled={!prompt.trim() || busy || loadingHistory} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0ea5c6] to-[#6754dc] text-sm font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? <><LoaderCircle size={17} className="animate-spin" /> FRONTIER sta pensando…</> : <>Invia a FRONTIER Copilot <ArrowUpRight size={17} /></>}
            </button>
          </form>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">Chat intelligente</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Domande, spiegazioni, analisi e pianificazione.</p></div>
            <div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">App Builder</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Crea e modifica applicazioni con anteprima interattiva.</p></div>
            <div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">Contesto persistente</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Conversazioni salvate e ripristinate dal cloud.</p></div>
          </div>
        </div>
      </section>
    </main>
  );
}
