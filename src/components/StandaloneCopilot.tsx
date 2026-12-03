"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Bot, Menu, MessageSquarePlus, Plus, Settings2, Sparkles, Trash2, UserRound } from "lucide-react";

type SavedAttachment = { pathname: string; name: string; size?: number; contentType?: string };
type Turn = { role: "user" | "assistant"; content: string; mode?: "build" | "chat"; attachments?: SavedAttachment[] };
type Thread = { id: string; title: string; updatedAt: number; messages: Turn[] };
const STORAGE_KEY = "frontier-copilot-threads-v1";
const starterPrompts = ["Aiutami a progettare una nuova applicazione", "Analizza e migliora questo codice", "Spiegami un argomento complesso in modo semplice", "Pianifica un progetto passo dopo passo"];
function newThread(): Thread { return { id: crypto.randomUUID(), title: "Nuova conversazione", updatedAt: Date.now(), messages: [] }; }
function timestampNow() { return Date.now(); }

export default function StandaloneCopilot({ embedded = false }: { embedded?: boolean }) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeId, setActiveId] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const active = threads.find((thread) => thread.id === activeId);
  const messages = active?.messages ?? [];

  useEffect(() => {
    let restored: Thread[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) as Thread[] : [];
      restored = Array.isArray(saved) ? saved.slice(0, 40) : [];
    } catch { restored = []; }
    fetch("/api/ai/conversations").then(async (response) => {
      if (!response.ok) throw new Error("Cronologia cloud non disponibile");
      const data = await response.json() as { conversations?: Array<{ id: string; title: string; updatedAt: string; messages: Turn[] }> };
      const cloud = (data.conversations ?? []).map((item) => ({
        id: item.id, title: item.title, updatedAt: new Date(item.updatedAt).getTime(),
        messages: Array.isArray(item.messages) ? item.messages.map((message) => ({ ...message, attachments: Array.isArray(message.attachments) ? message.attachments : [] })) : [],
      }));
      if (cloud.length) {
        setThreads(cloud); setActiveId(cloud[0].id);
      } else if (restored.length) {
        setThreads(restored); setActiveId(restored[0].id);
        await Promise.all(restored.map((thread) => fetch("/api/ai/conversations", {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: thread.id, title: thread.title, messages: thread.messages.slice(-80).map(({ role, content, mode, attachments }) => ({ role, content, mode, attachments })) }),
        })));
      } else {
        const first = newThread(); setThreads([first]); setActiveId(first.id);
      }
    }).catch(() => {
      const fallback = restored.length ? restored : [newThread()];
      setThreads(fallback); setActiveId(fallback[0].id);
      setError("Impossibile caricare la cronologia cloud: mostro la copia locale disponibile.");
    });
    fetch("/api/ai/preferences").then((r) => r.ok ? r.json() : null).then((data) => {
      if (typeof data?.preferences?.models?.chat === "string") setModel(data.preferences.models.chat);
    }).catch(() => undefined);
    fetch("/api/ai/models").then((r) => r.ok ? r.json() : null).then((data) => {
      setModels(Array.isArray(data?.models) ? data.models.map((item: { id: string }) => item.id) : []);
    }).catch(() => undefined);
  }, []);
  useEffect(() => { if (threads.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, 40))); }, [threads]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length, busy]);
  const grouped = useMemo(() => [...threads].sort((a, b) => b.updatedAt - a.updatedAt), [threads]);

  function startNew() {
    const thread = newThread(); setThreads((current) => [thread, ...current]); setActiveId(thread.id);
    setInput(""); setError(""); setSidebarOpen(false);
  }
  function deleteThread(id: string) {
    const remaining = threads.filter((thread) => thread.id !== id);
    if (!remaining.length) { const thread = newThread(); setThreads([thread]); setActiveId(thread.id); }
    else { setThreads(remaining); if (activeId === id) setActiveId(remaining[0].id); }
    void fetch(`/api/ai/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  async function persistThread(thread: Thread) {
    let lastError = "Errore di rete";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch("/api/ai/conversations", {
          method: "PUT",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: thread.id, title: thread.title, messages: thread.messages.slice(-80).map(({ role, content, mode, attachments }) => ({ role, content, mode, attachments })) }),
        });
        if (response.ok) return;
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        lastError = `Salvataggio cloud fallito (HTTP ${response.status}): ${payload?.error || response.statusText || "Errore del server"}`;
        // Retry only transient server failures. Auth and validation errors
        // should be surfaced immediately instead of sending duplicate writes.
        if (response.status < 500 || attempt === 2) throw new Error(lastError);
      } catch (reason) {
        if (reason instanceof Error && reason.message.startsWith("Salvataggio cloud fallito")) throw reason;
        lastError = reason instanceof Error ? reason.message : "Errore di rete";
        if (attempt === 2) throw new Error(`Salvataggio cloud non riuscito dopo 3 tentativi: ${lastError}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    throw new Error(lastError);
  }
  async function send(text = input) {
    const content = text.trim();
    if (!content || busy || !active) return;
    const history = [...active.messages, { role: "user" as const, content, mode: "chat" as const, attachments: [] }];
    const title = active.messages.length ? active.title : content.slice(0, 48);
    const pendingThread = { ...active, title, messages: history, updatedAt: timestampNow() };
    setThreads((current) => current.map((thread) => thread.id === active.id ? pendingThread : thread));
    setInput(""); setBusy(true); setError("");
    try {
      await persistThread(pendingThread);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La cronologia non è stata salvata sul server.");
    }
    try {
      const response = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history.slice(-20).map(({ role, content }) => ({ role, content })), model: model || undefined }) });
      const result = await response.json() as { message?: string; error?: string };
      if (!response.ok || !result.message) throw new Error(result.error || `Richiesta non riuscita (${response.status})`);
      const completedThread = { ...pendingThread, messages: [...history, { role: "assistant" as const, content: result.message, mode: "chat" as const, attachments: [] }], updatedAt: timestampNow() };
      setThreads((current) => current.map((thread) => thread.id === active.id ? completedThread : thread));
      try { await persistThread(completedThread); }
      catch (reason) {
        const detail = reason instanceof Error ? reason.message : "Errore sconosciuto";
        setError(`Risposta ricevuta ma non salvata nel cloud. La copia locale resta disponibile. ${detail}`);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Copilot non è riuscito a rispondere."); }
    finally { setBusy(false); }
  }

  return (
    <main className={`frontier-app-shell frontier-copilot flex ${embedded ? "h-full min-h-0" : "h-[100dvh]"} overflow-hidden bg-[#101411] text-[#edf2ed]`}>
      {sidebarOpen && <button aria-label="Chiudi menu" className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setSidebarOpen(false)} />}
      <aside className={`${sidebarOpen ? "translate-x-0" : "-translate-x-full"} fixed inset-y-0 left-0 z-40 flex w-[286px] flex-col border-r border-white/[.08] bg-[#171d19] p-3 transition-transform md:relative md:z-10 md:translate-x-0`}>
        <div className="flex h-12 items-center justify-between px-2">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold tracking-tight"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#62e9f4] text-[#182016]"><Sparkles size={17} /></span> FRONTIER <span className="text-[#829087]">/ AI</span></Link>
          <button onClick={() => setSidebarOpen(false)} className="rounded-lg p-2 text-[#98a49b] md:hidden"><Menu size={17} /></button>
        </div>
        <button onClick={startNew} className="mt-5 flex h-10 items-center gap-2 rounded-xl border border-[#344560] bg-[#101a2d]/[.04] px-3 text-xs font-medium hover:bg-[#101a2d]/[.08]"><MessageSquarePlus size={15} /> Nuova chat <Plus size={14} className="ml-auto" /></button>
        <p className="mb-2 mt-7 px-2 text-[10px] font-semibold uppercase tracking-[.15em] text-[#7e8b82]">Recenti · su questo dispositivo</p>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {grouped.map((thread) => <div key={thread.id} className={`group flex items-center gap-1 rounded-lg px-2 ${thread.id === activeId ? "bg-[#101a2d]/[.09]" : "hover:bg-[#101a2d]/[.05]"}`}>
            <button onClick={() => { setActiveId(thread.id); setSidebarOpen(false); }} className="min-w-0 flex-1 truncate py-2.5 text-left text-xs text-[#d3dbd4]">{thread.title}</button>
            <button onClick={() => deleteThread(thread.id)} aria-label="Elimina conversazione" className="rounded p-1 text-[#77837a] opacity-0 hover:text-red-300 group-hover:opacity-100"><Trash2 size={12} /></button>
          </div>)}
        </div>
        <div className="border-t border-white/[.08] pt-3">
          <Link href="/settings/ai" className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-[#aeb9b0] hover:bg-[#101a2d]/[.05]"><Settings2 size={15} /> AI e modelli</Link>
          <Link href="/" className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-[#aeb9b0] hover:bg-[#101a2d]/[.05]"><ArrowLeft size={15} /> Torna a Workspace</Link>
        </div>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[.08] px-3 sm:px-6">
          <div className="flex items-center gap-2"><button onClick={() => setSidebarOpen(true)} className="rounded-lg p-2 text-[#9ba79e] hover:bg-[#101a2d]/[.06] md:hidden"><Menu size={17} /></button><div className="frontier-3d-type text-sm font-semibold">Copilot</div><span className="rounded-full border border-[#62e9f4]/20 bg-[#62e9f4]/10 px-2 py-1 text-[9px] font-medium text-[#a5f3fc]">AI workspace</span></div>
          <div className="flex items-center gap-2"><label className="hidden items-center gap-2 text-[10px] text-[#86948a] sm:flex">MODEL <select value={model} onChange={(e) => setModel(e.target.value)} className="max-w-[220px] rounded-lg border border-[#344560] bg-[#111b30] px-2 py-1.5 text-[10px] text-[#e4ece4]">{!model && <option value="">Predefinito account</option>}{models.map((id) => <option key={id} value={id}>{id}</option>)}</select></label><Link href="/settings/ai" aria-label="Impostazioni AI" className="rounded-lg p-2 text-[#9ba79e] hover:bg-[#101a2d]/[.06]"><Settings2 size={16} /></Link></div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col px-4 pb-4 pt-8 sm:px-8 sm:pt-12">
            {!messages.length ? <div className="my-auto">
              <div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-[#62e9f4] text-[#07131f] shadow-[0_0_60px_rgba(185,242,124,.12)]"><Sparkles size={25} /></div>
              <p className="text-center text-[11px] font-semibold uppercase tracking-[.18em] text-[#a8baaa]">FRONTIER INTELLIGENCE</p>
              <h1 className="mt-3 text-center text-3xl font-semibold tracking-[-.05em] sm:text-[42px]">Da dove iniziamo?</h1>
              <p className="mx-auto mt-3 max-w-md text-center text-sm leading-6 text-[#89978d]">Un copilota per pensare, creare, programmare e risolvere problemi. Puoi iniziare qui, senza aprire un progetto.</p>
              <div className="mt-9 grid gap-2 sm:grid-cols-2">{starterPrompts.map((prompt) => <button key={prompt} onClick={() => void send(prompt)} className="rounded-xl border border-white/[.09] bg-[#101a2d]/[.025] p-4 text-left text-xs leading-5 text-[#c4cec5] transition hover:border-[#62e9f4]/30 hover:bg-[#62e9f4]/[.05]">{prompt}<ArrowUp size={13} className="float-right mt-1 rotate-45 text-[#a78bfa]" /></button>)}</div>
            </div> : <div className="space-y-7">
              {messages.map((message, index) => <article key={index} className={`flex gap-3 ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                {message.role === "assistant" && <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#62e9f4] text-[#07131f]"><Bot size={17} /></div>}
                <div className={`max-w-[88%] whitespace-pre-wrap text-[13px] leading-7 sm:max-w-[82%] ${message.role === "user" ? "rounded-2xl rounded-br-md bg-[#1a2c46] px-4 py-3 text-[#eef3ee]" : "pt-1 text-[#d9e2da]"}`}>{message.content}</div>
                {message.role === "user" && <div className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-[#344560] text-[#a7b3a9]"><UserRound size={15} /></div>}
              </article>)}
              {busy && <div className="flex items-center gap-3 text-xs text-[#9baa9d]"><div className="grid h-8 w-8 place-items-center rounded-xl bg-[#62e9f4] text-[#07131f]"><Bot size={16} /></div><span className="animate-pulse">FRONTIER sta elaborando…</span></div>}
              <div ref={endRef} />
            </div>}
            {error && <div role="alert" className="mt-6 rounded-xl border border-red-400/20 bg-red-400/[.07] px-4 py-3 text-xs leading-5 text-red-200">{error}</div>}
          </div>
        </div>
        <div className="shrink-0 px-3 pb-4 pt-2 sm:px-6 sm:pb-6">
          <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="mx-auto max-w-[820px] rounded-2xl border border-white/[.12] bg-[#1b231d] p-2 shadow-[0_12px_60px_rgba(0,0,0,.24)] focus-within:border-[#62e9f4]/35">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} rows={2} maxLength={8000} disabled={busy} placeholder="Chiedi a FRONTIER qualsiasi cosa…" className="max-h-40 min-h-14 w-full resize-y border-0 bg-transparent px-3 py-2 text-sm leading-6 text-white placeholder:text-[#77847a] outline-none ring-0 focus:border-0 focus:outline-none focus:ring-0" />
            <div className="flex items-center justify-between px-1 pb-1"><div className="flex items-center gap-2 text-[10px] text-[#78867b]"><span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#62e9f4]" /> NVIDIA NIM</span><span>·</span><span>Invio per inviare</span></div><button type="submit" disabled={!input.trim() || busy} aria-label="Invia messaggio" className="grid h-9 w-9 place-items-center rounded-xl bg-[#62e9f4] text-[#07131f] transition hover:bg-[#a5f3fc] disabled:opacity-40"><ArrowUp size={17} /></button></div>
          </form>
          <p className="mt-2 text-center text-[9px] text-[#68756c]">Le risposte AI possono contenere errori. Verifica le informazioni importanti.</p>
        </div>
      </section>
    </main>
  );
}
