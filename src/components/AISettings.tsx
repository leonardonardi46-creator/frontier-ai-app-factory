"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type Preferences = {
  models: { build: string; chat: string; vision: string; image: string };
  pinnedModels: string[];
};
type Model = { id: string; ownedBy?: string };
type TestResult = { ok?: boolean; model?: string; error?: string; detail?: string; stage?: string; status?: number };

const empty: Preferences = {
  models: { build: "", chat: "", vision: "", image: "" },
  pinnedModels: [],
};

const tasks = [
  ["build", "Generazione app e codice", "Modello usato per creare e modificare le applicazioni."],
  ["chat", "Chat AI", "Modello predefinito per le conversazioni."],
  ["vision", "Visione", "Modello per analizzare immagini e allegati visivi."],
  ["image", "Generazione immagini", "ID del modello/endpoint NVIDIA per generare immagini."],
] as const;

export default function AISettings() {
  const [preferences, setPreferences] = useState<Preferences>(empty);
  const [models, setModels] = useState<Model[]>([]);
  const [customModel, setCustomModel] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && localStorage.getItem("frontier-compact-ui") === "true");
  const [reduceMotion, setReduceMotion] = useState(() => typeof window !== "undefined" && localStorage.getItem("frontier-reduce-motion") === "true");
  const [largerText, setLargerText] = useState(() => typeof window !== "undefined" && localStorage.getItem("frontier-larger-text") === "true");
  const [highContrast, setHighContrast] = useState(() => typeof window !== "undefined" && localStorage.getItem("frontier-high-contrast") === "true");
  const [disableHover, setDisableHover] = useState(() => typeof window !== "undefined" && localStorage.getItem("frontier-disable-hover") === "true");
  const [reduceTransparency, setReduceTransparency] = useState(() => typeof window !== "undefined" && localStorage.getItem("frontier-reduce-transparency") === "true");

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/ai/preferences").then(async (r) => {
        if (!r.ok) throw new Error("Impossibile caricare le preferenze");
        return r.json() as Promise<{ preferences: Preferences }>;
      }),
      fetch("/api/ai/models").then(async (r) => {
        if (!r.ok) throw new Error("Catalogo NVIDIA non disponibile: puoi comunque inserire un ID modello manualmente");
        return r.json() as Promise<{ models: Model[] }>;
      }).catch(() => ({ models: [] as Model[] })),
    ]).then(([saved, catalog]) => {
      if (!active) return;
      setPreferences(saved.preferences);
      setModels(catalog.models ?? []);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Errore di caricamento");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const values = {
      "frontier-compact-ui": compact,
      "frontier-reduce-motion": reduceMotion,
      "frontier-larger-text": largerText,
      "frontier-high-contrast": highContrast,
      "frontier-disable-hover": disableHover,
      "frontier-reduce-transparency": reduceTransparency,
    };
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, String(value));
    root.dataset.frontierCompact = String(compact);
    root.dataset.frontierReduceMotion = String(reduceMotion);
    root.dataset.frontierLargerText = String(largerText);
    root.dataset.frontierHighContrast = String(highContrast);
    root.dataset.frontierDisableHover = String(disableHover);
    root.dataset.frontierReduceTransparency = String(reduceTransparency);
  }, [compact, reduceMotion, largerText, highContrast, disableHover, reduceTransparency]);

  const available = useMemo(() => [...new Set([...preferences.pinnedModels, ...Object.values(preferences.models).filter(Boolean)])].sort(), [preferences]);
  const catalogIds = useMemo(() => [...new Set([...models.map((m) => m.id), ...preferences.pinnedModels])].sort(), [models, preferences.pinnedModels]);

  async function save(next: Preferences) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/ai/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const result = await response.json() as { preferences?: Preferences; error?: string };
      if (!response.ok || !result.preferences) throw new Error(result.error || "Salvataggio non riuscito");
      setPreferences(result.preferences);
      setNotice("Preferenze salvate. Saranno mantenute anche dopo logout e su altri dispositivi.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Salvataggio non riuscito");
    } finally {
      setSaving(false);
    }
  }

  async function testModel() {
    setTesting(true); setTestResult(null);
    try {
      const response = await fetch("/api/ai/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(preferences.models.chat ? { model: preferences.models.chat } : {}) });
      const result = await response.json() as TestResult;
      if (!response.ok || !result.ok) throw Object.assign(new Error(result.error || `Test non riuscito (HTTP ${response.status})`), { result });
      setTestResult(result);
    } catch (reason) {
      const detail = reason instanceof Error ? (reason as Error & { result?: TestResult }).result : undefined;
      setTestResult(detail || { ok: false, error: reason instanceof Error ? reason.message : "Test NVIDIA non riuscito" });
    } finally { setTesting(false); }
  }

  function togglePinned(id: string) {
    const removing = preferences.pinnedModels.includes(id);
    const pinnedModels = removing
      ? preferences.pinnedModels.filter((item) => item !== id)
      : [...preferences.pinnedModels, id];
    const models = removing
      ? Object.fromEntries(Object.entries(preferences.models).map(([task, model]) => [task, model === id ? "" : model])) as Preferences["models"]
      : preferences.models;
    setPreferences((current) => ({ ...current, models, pinnedModels }));
  }

  if (loading) return <main className="min-h-screen bg-[#070b16] p-6 text-sm text-[#91a5c2]">Caricamento impostazioni AI…</main>;

  return (
    <main className="frontier-app-shell min-h-screen bg-black px-4 py-8 text-[#d7e8ff] sm:px-6">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between gap-3"><Link href="/" className="text-xs font-medium text-[#38e8ff] underline">← Torna a FRONTIER</Link><div className="flex items-center gap-3"><Link href="/settings/plugins" className="text-xs font-medium text-[#38e8ff] underline">Plugin e connessioni</Link><Link href="/copilot" className="text-xs font-medium text-[#38e8ff] underline">Apri Copilot →</Link></div></div>
        <header className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#91a5c2]">Impostazioni app</p>
          <h1 className="frontier-3d-type mt-2 text-2xl font-semibold">AI e modelli</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#91a5c2]">Scegli quali modelli tenere disponibili e imposta un modello predefinito per ogni funzione. Le preferenze sono salvate nel tuo account, non soltanto nella sessione corrente.</p>
        </header>

        <section className="mt-7 rounded-2xl border border-[#303030] bg-[#090909] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-sm font-semibold">Catalogo NVIDIA NIM</h2><p className="mt-1 text-xs text-[#89958d]">{models.length ? `${models.length} modelli restituiti dal catalogo live` : "Catalogo live non disponibile; puoi aggiungere gli ID manualmente."}</p></div>
            <button type="button" onClick={() => location.reload()} className="rounded-lg border border-[#344560] px-3 py-2 text-xs font-medium">Aggiorna catalogo</button>
          </div>
          <div className="mt-5">
            <label className="block text-xs font-medium">Aggiungi un modello tramite ID NVIDIA</label>
            <div className="mt-2 flex gap-2">
              <input value={customModel} onChange={(e) => setCustomModel(e.target.value)} placeholder="es. meta/llama-3.3-70b-instruct" className="h-10 min-w-0 flex-1 rounded-lg border border-[#344560] px-3 text-sm" />
              <button type="button" onClick={() => { const id = customModel.trim(); if (id && /^[A-Za-z0-9._/-]{1,200}$/.test(id)) { togglePinned(id); setCustomModel(""); } }} className="rounded-lg bg-[#0ea5c6] px-4 text-xs font-medium text-white">Aggiungi</button>
            </div>
          </div>
          <div className="mt-5">
            <h3 className="text-xs font-semibold">I tuoi modelli disponibili</h3>
            <p className="mt-1 text-xs text-[#89958d]">Seleziona i modelli che vuoi tenere nella tua lista personale.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {catalogIds.map((id) => <label key={id} className="flex min-w-0 items-center gap-2 rounded-lg border border-[#263650] p-2.5 text-xs"><input type="checkbox" checked={preferences.pinnedModels.includes(id)} onChange={() => togglePinned(id)} /><span className="min-w-0 break-all">{id}</span></label>)}
            </div>
            {!catalogIds.length && <p className="mt-3 text-xs text-[#89958d]">Nessun modello ancora aggiunto. Aggiorna il catalogo o inserisci un ID.</p>}
          </div>
        </section>

        <section className="mt-5 rounded-2xl border border-[#303030] bg-[#090909] p-4 sm:p-6">
          <h2 className="text-sm font-semibold">Modelli predefiniti</h2>
          <p className="mt-1 text-xs text-[#89958d]">Le scelte qui rimangono fisse finché non le cambi da queste impostazioni.</p>
          <div className="mt-4 grid gap-4">
            {tasks.map(([key, title, description]) => <label key={key} className="block text-xs font-medium">{title}<span className="mt-1 block font-normal text-[#89958d]">{description}</span>
              <select value={preferences.models[key]} onChange={(e) => setPreferences((current) => ({ ...current, models: { ...current.models, [key]: e.target.value }, pinnedModels: e.target.value ? [...new Set([...current.pinnedModels, e.target.value])] : current.pinnedModels }))} className="mt-2 h-10 w-full rounded-lg border border-[#344560] bg-[#101a2d] px-3 text-xs">
                <option value="">Predefinito NVIDIA (server)</option>
                {available.map((id) => <option key={id} value={id}>{id}</option>)}
              </select>
            </label>)}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" disabled={testing} onClick={() => void testModel()} className="rounded-lg border border-[#38e8ff]/50 px-4 py-2.5 text-xs font-semibold text-[#8cefff] disabled:opacity-50">{testing ? "Test NVIDIA in corso…" : "Testa il modello selezionato"}</button>
            {testResult && <span role="status" className={`text-xs ${testResult.ok ? "text-emerald-300" : "text-red-300"}`}>{testResult.ok ? `Connessione verificata · ${testResult.model || "modello server"}` : `${testResult.error || "Test non riuscito"}${testResult.detail ? ` · ${testResult.detail}` : ""}${testResult.stage ? ` · fase: ${testResult.stage}` : ""}`}</span>}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" disabled={saving} onClick={() => void save(preferences)} className="rounded-lg bg-[#0ea5c6] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{saving ? "Salvataggio…" : "Salva impostazioni"}</button>
            {notice && <span role="status" className="text-xs text-[#3d7653]">{notice}</span>}
            {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
          </div>
        </section>
        <section className="mt-5 rounded-2xl border border-[#303030] bg-[#090909] p-4 sm:p-6">
          <h2 className="text-sm font-semibold">Preferenze dell’app</h2>
          <p className="mt-1 text-xs text-[#89958d]">Queste opzioni vengono salvate su questo dispositivo e applicate subito.</p>
          <label className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-[#252525] p-3 text-xs"><span><strong className="block text-[#e5e7eb]">Interfaccia compatta</strong><span className="mt-1 block text-[#89958d]">Riduce spaziature e dimensioni delle schede.</span></span><input type="checkbox" checked={compact} onChange={(event) => setCompact(event.target.checked)} /></label>
          <label className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[#252525] p-3 text-xs"><span><strong className="block text-[#e5e7eb]">Riduci animazioni</strong><span className="mt-1 block text-[#89958d]">Disattiva animazioni decorative e transizioni non essenziali.</span></span><input type="checkbox" checked={reduceMotion} onChange={(event) => setReduceMotion(event.target.checked)} /></label>
          <label className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[#252525] p-3 text-xs"><span><strong className="block text-[#e5e7eb]">Testo più grande</strong><span className="mt-1 block text-[#89958d]">Aumenta la leggibilità dei testi e dei controlli.</span></span><input type="checkbox" checked={largerText} onChange={(event) => setLargerText(event.target.checked)} /></label>
          <label className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[#252525] p-3 text-xs"><span><strong className="block text-[#e5e7eb]">Contrasto elevato</strong><span className="mt-1 block text-[#89958d]">Rende più visibili bordi, testi secondari e campi.</span></span><input type="checkbox" checked={highContrast} onChange={(event) => setHighContrast(event.target.checked)} /></label>
          <label className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[#252525] p-3 text-xs"><span><strong className="block text-[#e5e7eb]">Disattiva effetti al passaggio</strong><span className="mt-1 block text-[#89958d]">Rimuove sollevamento e bagliori hover dai pulsanti.</span></span><input type="checkbox" checked={disableHover} onChange={(event) => setDisableHover(event.target.checked)} /></label>
          <label className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[#252525] p-3 text-xs"><span><strong className="block text-[#e5e7eb]">Riduci trasparenze</strong><span className="mt-1 block text-[#89958d]">Usa pannelli più opachi e disattiva gli effetti vetro.</span></span><input type="checkbox" checked={reduceTransparency} onChange={(event) => setReduceTransparency(event.target.checked)} /></label>
          <div className="mt-4 flex flex-wrap items-center gap-2"><button type="button" onClick={() => { setCompact(false); setReduceMotion(false); setLargerText(false); setHighContrast(false); setDisableHover(false); setReduceTransparency(false); }} className="rounded-lg border border-[#343434] px-3 py-2 text-xs text-[#cbd5e1]">Ripristina preferenze locali</button><span className="text-[11px] text-[#737373]">Tema nero attivo · le preferenze non modificano i dati del tuo account.</span></div>
        </section>
        <p className="mt-5 text-xs leading-5 text-[#89958d]">Nota: NVIDIA può rendere disponibili modelli con capacità diverse. La presenza nel catalogo non garantisce che ogni modello supporti chat, visione o generazione immagini; il servizio verifica la compatibilità quando viene utilizzato. La chiave API rimane esclusivamente sul server.</p>
      </div>
    </main>
  );
}
