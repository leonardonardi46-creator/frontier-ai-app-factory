"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Code2, LoaderCircle, MessageSquareText, Sparkles } from "lucide-react";
import StandaloneCopilot from "@/components/StandaloneCopilot";

type Mode = "build" | "chat";

async function createProject(name: string, description: string) {
  const response = await fetch("/api/projects", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description }),
  });
  const result = await response.json().catch(() => ({})) as { project?: { id: string }; error?: string };
  if (!response.ok || !result.project?.id) {
    throw new Error(result.error || `Impossibile creare il progetto (${response.status})`);
  }
  return result.project.id;
}

export default function CopilotHome() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("build");
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function startBuild(event: React.FormEvent) {
    event.preventDefault();
    const brief = prompt.trim();
    if (!brief || busy) return;
    setBusy(true);
    setError("");
    try {
      const projectName = name.trim() || brief.split(/[.!?\n]/)[0].slice(0, 72) || "Nuova app";
      const id = await createProject(projectName, brief);
      router.push(`/projects/${id}?ai=build&prompt=${encodeURIComponent(brief)}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Non è stato possibile avviare la creazione dell&apos;app.");
      setBusy(false);
    }
  }

  return (
    <main className="frontier-app-shell flex h-[100dvh] flex-col overflow-hidden bg-[#080d18] text-[#edf2ed]">
      <header className="z-20 flex shrink-0 flex-col gap-3 border-b border-white/[.08] bg-[#0b1425] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#62e9f4] to-[#8b5cf6] text-[#08111c]"><Sparkles size={18} /></span>
          <div><p className="text-sm font-semibold tracking-wide">FRONTIER COPILOT</p><p className="text-[10px] text-[#91a5c2]">Scegli come vuoi usare l&apos;intelligenza artificiale</p></div>
        </div>
        <nav className="grid grid-cols-2 gap-1 rounded-xl border border-[#263650] bg-[#101a2d] p-1" aria-label="Modalità Copilot">
          <button type="button" onClick={() => setMode("build")} aria-pressed={mode === "build"} className={`flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${mode === "build" ? "bg-[#183449] text-[#7cecf4] shadow-sm" : "text-[#91a5c2] hover:text-white"}`}><Code2 size={15} /> Build App</button>
          <button type="button" onClick={() => setMode("chat")} aria-pressed={mode === "chat"} className={`flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${mode === "chat" ? "bg-[#183449] text-[#7cecf4] shadow-sm" : "text-[#91a5c2] hover:text-white"}`}><MessageSquareText size={15} /> AI Chat</button>
        </nav>
      </header>

      <section className="min-h-0 flex-1">
        {mode === "chat" ? <StandaloneCopilot embedded /> : (
          <div className="flex h-full min-h-0 items-center justify-center overflow-y-auto px-4 py-8 sm:px-8">
            <div className="w-full max-w-2xl">
              <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-[#62e9f4]/20 bg-[#10283a] text-[#62e9f4] shadow-[0_0_70px_rgba(98,233,244,.10)]"><Code2 size={27} /></div>
              <p className="mt-6 text-center text-[10px] font-bold uppercase tracking-[.22em] text-[#62e9f4]">FRONTIER APP BUILDER</p>
              <h1 className="mt-3 text-center text-3xl font-semibold tracking-[-.05em] sm:text-5xl">Costruiamo la tua app.</h1>
              <p className="mx-auto mt-4 max-w-lg text-center text-sm leading-6 text-[#91a5c2]">Descrivi cosa vuoi realizzare. FRONTIER creerà un progetto, genererà il codice, tenterà la compilazione e aprirà l&apos;editor con anteprima e cronologia dei checkpoint.</p>

              <form onSubmit={startBuild} className="mt-9 rounded-2xl border border-[#263650] bg-[#101a2d] p-3 shadow-[0_24px_80px_rgba(0,0,0,.25)] sm:p-5">
                <label className="block text-xs font-medium text-[#c8d5e8]">Nome progetto <span className="font-normal text-[#71839e]">(facoltativo)</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} placeholder="Es. La mia app" className="mt-2 h-11 w-full rounded-xl border border-[#344560] bg-[#0b1425] px-3 text-sm text-white outline-none placeholder:text-[#65758d] focus:border-[#62e9f4]/60" />
                </label>
                <label className="mt-4 block text-xs font-medium text-[#c8d5e8]">Che cosa vuoi creare?
                  <textarea required value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={2000} rows={6} placeholder="Descrivi le schermate, le funzioni, lo stile e come dovrebbe comportarsi la tua applicazione…" className="mt-2 w-full resize-y rounded-xl border border-[#344560] bg-[#0b1425] px-3 py-3 text-sm leading-6 text-white outline-none placeholder:text-[#65758d] focus:border-[#62e9f4]/60" />
                </label>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[10px] text-[#71839e]">La modalità Build App può modificare il codice del progetto.</p>
                  <span className="text-[10px] tabular-nums text-[#71839e]">{prompt.length}/2000</span>
                </div>
                {error && <p role="alert" className="mt-3 rounded-lg border border-red-400/20 bg-red-400/[.07] px-3 py-2 text-xs text-red-200">{error}</p>}
                <button type="submit" disabled={!prompt.trim() || busy} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0ea5c6] to-[#6754dc] text-sm font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
                  {busy ? <><LoaderCircle size={17} className="animate-spin" /> Preparazione progetto…</> : <>Crea progetto e avvia Build App <ArrowUpRight size={17} /></>}
                </button>
              </form>

              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">Generazione codice</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Il modello crea o aggiorna i file dell&apos;app.</p></div>
                <div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">Compilazione</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">FRONTIER verifica la build e tenta la correzione degli errori.</p></div>
                <div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">Checkpoint</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Le modifiche generate vengono salvate nella cronologia del progetto.</p></div>
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
