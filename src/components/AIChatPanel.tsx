"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  ImagePlus,
  LoaderCircle,
  Paperclip,
  Send,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";

type ProviderId = "openai" | "anthropic" | "ollama" | "nvidia";
type ChatMode = "build" | "chat";
type Attachment = { pathname: string; name: string; size: number; contentType: string };
type Message = {
  id: string; role: "user" | "assistant"; content: string;
  mode?: ChatMode; createdAt?: number; attachments?: Attachment[]; image?: string;
};
type SavedConversation = {
  id: string; title: string; updatedAt: string;
  messages: Array<{ sequence?: number; role: "user" | "assistant"; content: string; mode?: ChatMode; attachments?: Attachment[] }>;
};
type Provider = { id: ProviderId; configured: boolean };
type ResponseData<T> = T & { error?: string };

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = (await response.json().catch(() => ({}))) as ResponseData<T>;
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function safeFilename(name: string) {
  return name.replace(/[^A-Za-z0-9._-]/g, "_").slice(-180) || "attachment";
}

function createMessageId() {
  return crypto.randomUUID();
}

function messageTimestamp() {
  return Date.now();
}

const R2_SINGLE_LIMIT = 64 * 1024 * 1024;
const R2_PART_SIZE = 64 * 1024 * 1024;

async function uploadToR2(
  projectId: string,
  pathname: string,
  file: File,
  onProgress: (percentage: number) => void,
) {
  const endpoint = `/api/projects/${projectId}/ai/files`;
  const contentType = file.type || "application/octet-stream";
  const request = async <T,>(url: string, init: RequestInit) => {
    const response = await fetch(url, init);
    const data = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
    return data;
  };

  if (file.size <= R2_SINGLE_LIMIT) {
    await request<{ pathname: string }>(`${endpoint}?operation=single&pathname=${encodeURIComponent(pathname)}&size=${file.size}`, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: file,
    });
    onProgress(100);
    return { pathname, contentType };
  }

  const { uploadId } = await request<{ uploadId: string }>(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operation: "init", pathname, contentType, size: file.size }),
  });
  const parts: Array<{ partNumber: number; etag: string }> = [];
  try {
    const count = Math.ceil(file.size / R2_PART_SIZE);
    for (let index = 0; index < count; index += 1) {
      const partNumber = index + 1;
      const start = index * R2_PART_SIZE;
      const end = Math.min(file.size, start + R2_PART_SIZE);
      const response = await request<{ part: { partNumber: number; etag: string } }>(
        `${endpoint}?operation=part&pathname=${encodeURIComponent(pathname)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}&size=${file.size}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file.slice(start, end),
        },
      );
      parts.push(response.part);
      onProgress(Math.round((end / file.size) * 100));
    }
    await request<{ pathname: string }>(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation: "complete", pathname, uploadId, parts }),
    });
    return { pathname, contentType };
  } catch (error) {
    await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation: "abort", pathname, uploadId }),
    }).catch(() => undefined);
    throw error;
  }
}

export function AIChatPanel({
  projectId,
  currentCode,
  provider,
  onProviderChange,
  providers,
  providerError,
  onAppGenerated,
  onClose,
  initialPrompt = "",
}: {
  projectId: string;
  currentCode: string;
  provider: ProviderId;
  onProviderChange: (provider: ProviderId) => void;
  providers: Provider[];
  providerError: string;
  onAppGenerated: (code: string) => Promise<void>;
  onClose: () => void;
  initialPrompt?: string;
}) {
  const [mode, setMode] = useState<ChatMode>("build");
  const initialPromptSubmitted = useRef<string | null>(null);
  const sendBuildPromptRef = useRef<(prompt: string) => Promise<void>>(async () => undefined);
  const [inputs, setInputs] = useState<Record<ChatMode, string>>({ build: initialPrompt, chat: "" });

  const [buildMessages, setBuildMessages] = useState<Message[]>([
    { id: "build-welcome", role: "assistant", content: "Descrivi l'app da creare o la modifica da fare. La chat aggiorna il codice e apre l'anteprima." },
  ]);
  const [chatMessages, setChatMessages] = useState<Message[]>([
    { id: "chat-welcome", role: "assistant", content: "Ciao! Puoi farmi domande, allegare file o chiedermi di generare un'immagine.", mode: "chat" },
  ]);
  const [conversationId, setConversationId] = useState("");
  const conversationIdRef = useRef("");
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [pendingFiles, setPendingFiles] = useState<Record<ChatMode, Attachment[]>>({ build: [], chat: [] });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [testStatus, setTestStatus] = useState("");
  const [selectedModels, setSelectedModels] = useState({ build: "", chat: "", vision: "", image: "" });
  const [pinnedModels, setPinnedModels] = useState<string[]>([]);

  const refreshModels = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError("");
    try {
      const result = await requestJson<{ models?: Array<{ id: string }> }>("/api/ai/models");
      setModels((result.models ?? []).map((item) => item.id));
    } catch (reason) {
      setCatalogError(reason instanceof Error ? reason.message : "Catalogo NVIDIA non disponibile");
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(refreshModels);
    fetch("/api/ai/conversations", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Cronologia Copilot non disponibile");
        const data = await response.json() as { conversations?: SavedConversation[] };
        setConversations(data.conversations ?? []);
      })
      .catch((reason) => setHistoryError(reason instanceof Error ? reason.message : "Cronologia non disponibile"))
      .finally(() => setHistoryLoading(false));
    let active = true;
    fetch("/api/ai/preferences")
      .then(async (response) => {
        if (!response.ok) throw new Error("Preferenze AI non disponibili");
        return response.json() as Promise<{ preferences: { models: typeof selectedModels; pinnedModels: string[] } }>;
      })
      .then(({ preferences }) => {
        if (active) {
          setSelectedModels(preferences.models);
          setPinnedModels(preferences.pinnedModels);
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [refreshModels]);

  function updateModel(task: keyof typeof selectedModels, value: string) {
    const next = { ...selectedModels, [task]: value };
    const nextPinned = value ? [...new Set([...pinnedModels, value])] : pinnedModels;
    setSelectedModels(next);
    setPinnedModels(nextPinned);
    void fetch("/api/ai/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ models: next, pinnedModels: nextPinned }),
    }).then((response) => {
      if (!response.ok) throw new Error("Preferenza non salvata");
    }).catch(() => setCatalogError("Non è stato possibile salvare la preferenza. Apri Impostazioni AI e riprova."));
  }

  async function testNvidia() {
    setTestStatus("Verifica in corso…");
    try {
      const result = await requestJson<{ message: string }>("/api/ai/test", {
        method: "POST",
        body: JSON.stringify({ model: selectedModels.chat || undefined }),
      });
      setTestStatus(result.message || "Connessione NVIDIA verificata");
    } catch (reason) {
      setTestStatus(reason instanceof Error ? reason.message : "Test NVIDIA non riuscito");
    }
  }

  const nvidiaConfigured = providers.find((item) => item.id === "nvidia")?.configured ?? false;
  const configuredProvider = providers.find((item) => item.id === provider)?.configured ?? false;
  const allConversationMessages = [...buildMessages, ...chatMessages]
    .filter((message) => message.id !== "build-welcome" && message.id !== "chat-welcome")
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const fallbackMessage = mode === "build" ? buildMessages[0] : chatMessages[0];
  const messages: Message[] = allConversationMessages.length ? allConversationMessages : fallbackMessage ? [fallbackMessage] : [];
  const attachments = pendingFiles[mode];

  function updateMessages(target: ChatMode, update: (previous: Message[]) => Message[]) {
    if (target === "build") setBuildMessages(update); else setChatMessages(update);
  }

  async function persistConversation(build: Message[], chat: Message[], id = conversationIdRef.current) {
    if (!id) return;
    const savedMessages = [...build, ...chat]
      .filter((message) => message.id !== "build-welcome" && message.id !== "chat-welcome")
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
      .slice(-80)
      .map(({ role, content, mode: messageMode, attachments: messageAttachments }) => ({
        role, content, mode: messageMode ?? "chat", attachments: messageAttachments ?? [],
      }));
    if (!savedMessages.length) return;
    const title = (savedMessages.find((message) => message.role === "user")?.content || "Nuova conversazione").slice(0, 96);
    await requestJson<{ success: boolean }>("/api/ai/conversations", {
      method: "PUT", body: JSON.stringify({ id, title, messages: savedMessages }),
    });
    setConversations((previous) => [{
      id, title, updatedAt: new Date().toISOString(), messages: savedMessages,
    }, ...previous.filter((item) => item.id !== id)].slice(0, 40));
    setHistoryError("");
  }

  function startNewConversation() {
    const id = createMessageId(); conversationIdRef.current = id; setConversationId(id);
    setBuildMessages([{ id: "build-welcome", role: "assistant", content: "Descrivi l'app da creare o la modifica da fare. La chat aggiorna il codice e apre l'anteprima.", mode: "build" }]);
    setChatMessages([{ id: "chat-welcome", role: "assistant", content: "Ciao! Puoi farmi domande, allegare file o chiedermi di generare un'immagine.", mode: "chat" }]);
    setPendingFiles({ build: [], chat: [] }); setInputs({ build: "", chat: "" }); setError("");
  }

  function openConversation(item: SavedConversation) {
    conversationIdRef.current = item.id; setConversationId(item.id);
    setBuildMessages(item.messages.filter((message) => message.mode === "build").map((message, index) => ({ ...message, id: `${item.id}-build-${index}`, createdAt: message.sequence })));
    setChatMessages(item.messages.filter((message) => message.mode !== "build").map((message, index) => ({ ...message, id: `${item.id}-chat-${index}`, createdAt: message.sequence })));
    setMode(item.messages.at(-1)?.mode ?? "chat"); setPendingFiles({ build: [], chat: [] }); setInputs({ build: "", chat: "" }); setError("");
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const selected = Array.from(files);
    const target = mode;
    if (pendingFiles[target].length + selected.length > 10) {
      setError("Puoi allegare al massimo 10 file per messaggio.");
      return;
    }
    setError("");
    for (const file of selected) {
      setUploading(file.name);
      setUploadProgress(0);
      try {
        const pathname = `chat/${projectId}/${createMessageId()}-${safeFilename(file.name)}`;
        const blob = await uploadToR2(projectId, pathname, file, setUploadProgress);
        const uploaded: Attachment = {
          pathname: blob.pathname,
          name: file.name,
          size: file.size,
          contentType: blob.contentType,
        };
        setPendingFiles((previous) => ({
          ...previous,
          [target]: [...previous[target], uploaded],
        }));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : `Impossibile caricare ${file.name}`);
      } finally {
        setUploading("");
      }
    }
  }

  async function removeAttachment(attachment: Attachment) {
    const target = mode;
    setError("");
    try {
      await requestJson(`/api/projects/${projectId}/ai/files`, {
        method: "DELETE",
        body: JSON.stringify({ pathname: attachment.pathname, name: attachment.name }),
      });
      setPendingFiles((previous) => ({
        ...previous,
        [target]: previous[target].filter((item) => item.pathname !== attachment.pathname),
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossibile rimuovere il file");
    }
  }

  async function sendMessage(event?: React.FormEvent, promptOverride?: string, targetOverride?: ChatMode) {
    event?.preventDefault();
    const target = targetOverride ?? mode;
    const content = (promptOverride ?? inputs[target]).trim();
    if (!content || busy || uploading) return;
    const files = pendingFiles[target];
    const userMessage: Message = { id: createMessageId(), role: "user", content, mode: target, createdAt: messageTimestamp(), attachments: files };
    const previousMessages = [...buildMessages, ...chatMessages]
      .filter((message) => message.id !== "build-welcome" && message.id !== "chat-welcome")
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    const nextBuildMessages = target === "build" ? [...buildMessages.filter((message) => message.id !== "build-welcome"), userMessage] : buildMessages.filter((message) => message.id !== "build-welcome");
    const nextChatMessages = target === "chat" ? [...chatMessages.filter((message) => message.id !== "chat-welcome"), userMessage] : chatMessages.filter((message) => message.id !== "chat-welcome");
    updateMessages(target, () => target === "build" ? nextBuildMessages : nextChatMessages);
    const activeId = conversationIdRef.current || createMessageId(); conversationIdRef.current = activeId; setConversationId(activeId);
    await persistConversation(nextBuildMessages, nextChatMessages, activeId).catch(() => undefined);
    setInputs((previous) => ({ ...previous, [target]: "" }));
    setPendingFiles((previous) => ({ ...previous, [target]: [] }));
    setBusy(true);
    setError("");
    try {
      if (target === "build") {
        const result = await requestJson<{ code: string }>(`/api/projects/${projectId}/ai`, {
          method: "POST",
          body: JSON.stringify({
            instruction: content,
            provider,
            model: selectedModels.build || undefined,
            visionModel: selectedModels.vision || undefined,
            currentCode,
            history: previousMessages.slice(-20).map(({ role, content: text, attachments: previousAttachments }) => ({
              role, content: text,
              attachments: previousAttachments?.filter(({ pathname }) => pathname.startsWith(`chat/${projectId}/`)).map(({ pathname, name }) => ({ pathname, name })) ?? [],
            })),
            attachments: files.map(({ pathname, name }) => ({ pathname, name })),
          }),
        });
        await onAppGenerated(result.code);
        const assistantMessage: Message = { id: createMessageId(), role: "assistant", content: "Codice dell'app aggiornato. Controlla l'anteprima per verificare il risultato.", mode: target, createdAt: messageTimestamp() };
        const completedBuild = target === "build" ? [...nextBuildMessages, assistantMessage] : nextBuildMessages;
        const completedChat = target === "chat" ? [...nextChatMessages, assistantMessage] : nextChatMessages;
        updateMessages(target, () => target === "build" ? completedBuild : completedChat);
        await persistConversation(completedBuild, completedChat, activeId).catch(() => undefined);
      } else {
        const history = [...previousMessages, userMessage].slice(-20).map(({ role, content: text, attachments: previousAttachments }) => ({
          role, content: text,
          attachments: previousAttachments?.filter(({ pathname }) => pathname.startsWith(`chat/${projectId}/`)).map(({ pathname, name }) => ({ pathname, name })) ?? [],
        }));
        const result = await requestJson<{ message: string }>(`/api/projects/${projectId}/ai/chat`, {
          method: "POST",
          body: JSON.stringify({
            messages: history,
            model: selectedModels.chat || undefined,
            visionModel: selectedModels.vision || undefined,
            attachments: files.map(({ pathname, name }) => ({ pathname, name })),
          }),
        });
        const assistantMessage: Message = { id: createMessageId(), role: "assistant", content: result.message, mode: target, createdAt: messageTimestamp() };
        const completedChat = [...nextChatMessages, assistantMessage];
        updateMessages(target, () => completedChat);
        await persistConversation(nextBuildMessages, completedChat, activeId);
      }
    } catch (reason) {
      setInputs((previous) => ({ ...previous, [target]: content }));
      await persistConversation(nextBuildMessages, nextChatMessages, activeId).catch(() => undefined);
      if (files.length) {
        setPendingFiles((previous) => ({
          ...previous,
          [target]: [...files, ...previous[target]],
        }));
      }
      setError(reason instanceof Error ? reason.message : "La richiesta AI non è riuscita");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    sendBuildPromptRef.current = async (prompt: string) => {
      await sendMessage(undefined, prompt, "build");
    };
  });

  useEffect(() => {
    const prompt = initialPrompt.trim();
    if (!prompt || initialPromptSubmitted.current === prompt) return;
    initialPromptSubmitted.current = prompt;
    setMode("build");
    setInputs((previous) => ({ ...previous, build: prompt }));
    void sendBuildPromptRef.current(prompt);
  }, [initialPrompt]);

  async function generateImage() {
    const prompt = inputs[mode].trim();
    if (!prompt || busy || uploading || !nvidiaConfigured) return;
    const target = mode;
    const userMessage: Message = { id: createMessageId(), role: "user", content: `Genera un'immagine: ${prompt}`, mode: target, createdAt: messageTimestamp() };
    const nextBuildMessages = target === "build" ? [...buildMessages.filter((message) => message.id !== "build-welcome"), userMessage] : buildMessages.filter((message) => message.id !== "build-welcome");
    const nextChatMessages = target === "chat" ? [...chatMessages.filter((message) => message.id !== "chat-welcome"), userMessage] : chatMessages.filter((message) => message.id !== "chat-welcome");
    updateMessages(target, () => target === "build" ? nextBuildMessages : nextChatMessages);
    const activeId = conversationIdRef.current || createMessageId(); conversationIdRef.current = activeId; setConversationId(activeId);
    await persistConversation(nextBuildMessages, nextChatMessages, activeId).catch(() => undefined);
    setInputs((previous) => ({ ...previous, [target]: "" }));
    setBusy(true);
    setError("");
    try {
      const result = await requestJson<{ image: string }>(`/api/projects/${projectId}/ai/image`, {
        method: "POST",
        body: JSON.stringify({ prompt, model: selectedModels.image || undefined }),
      });
      const assistantMessage: Message = { id: createMessageId(), role: "assistant", content: "Ecco l'immagine generata da NVIDIA.", mode: target, createdAt: messageTimestamp(), image: result.image };
      const completedBuild = target === "build" ? [...nextBuildMessages, assistantMessage] : nextBuildMessages;
      const completedChat = target === "chat" ? [...nextChatMessages, assistantMessage] : nextChatMessages;
      updateMessages(target, () => target === "build" ? completedBuild : completedChat);
      await persistConversation(completedBuild, completedChat, activeId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Generazione immagine non riuscita");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex max-h-[48vh] min-h-[310px] shrink-0 flex-col border-b border-[#dfe7df] bg-[#f7f9f6]">
      <header className="flex shrink-0 items-center justify-between border-b border-[#e2e8e1] px-3 py-2 sm:px-5">
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg bg-[#e9eee8] p-1" role="tablist" aria-label="Modalità chat AI">
            <button type="button" role="tab" aria-selected={mode === "build"} onClick={() => { setMode("build"); setError(""); }} className={`rounded-md px-3 py-1.5 text-[11px] font-medium ${mode === "build" ? "bg-white text-[#315844] shadow-sm" : "text-[#89938e]"}`}>Costruisci app</button>
            <button type="button" role="tab" aria-selected={mode === "chat"} onClick={() => { setMode("chat"); setError(""); }} className={`rounded-md px-3 py-1.5 text-[11px] font-medium ${mode === "chat" ? "bg-white text-[#315844] shadow-sm" : "text-[#89938e]"}`}>Chat AI</button>
          </div>
          {mode === "build" && <select aria-label="Provider AI per costruire l'app" value={provider} onChange={(event) => onProviderChange(event.target.value as ProviderId)} className="h-8 rounded-lg border border-[#dce5dc] bg-white px-2 text-[10px]">
            <option value="nvidia">NVIDIA NIM</option>
            <option value="ollama">Ollama</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
          </select>}
        </div>

        <div className="flex items-center gap-1">
          <button type="button" onClick={startNewConversation} className="rounded-lg border border-[#dce5dc] bg-white px-2.5 py-1.5 text-[10px] font-medium text-[#52685a]">Nuova chat</button>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-lg border border-[#dce5dc] bg-white px-2.5 py-1.5 text-[10px] font-medium text-[#52685a]">Cronologia {historyLoading ? "…" : `(${conversations.length})`}</summary>
            <div className="absolute right-0 top-9 z-50 max-h-64 w-[min(88vw,300px)] overflow-y-auto rounded-xl border border-[#dce5dc] bg-white p-2 shadow-xl">
              {historyError && <p className="px-2 py-1 text-[10px] text-red-600">{historyError}</p>}
              {conversations.length === 0 && <p className="px-2 py-2 text-[10px] text-[#89938e]">Nessuna conversazione salvata.</p>}
              {conversations.map((item) => <button key={item.id} type="button" onClick={() => openConversation(item)} className={`block w-full truncate rounded-lg px-2 py-2 text-left text-[11px] ${item.id === conversationId ? "bg-[#e9eee8] text-[#315844]" : "text-[#52685a] hover:bg-[#f3f6f2]"}`}>{item.title}</button>)}
            </div>
          </details>
        </div>
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-lg border border-[#dce5dc] bg-white px-2.5 py-1.5 text-[10px] font-medium text-[#52685a]">AI e modelli</summary>
          <div className="absolute right-0 top-9 z-40 w-[min(88vw,340px)] rounded-xl border border-[#dce5dc] bg-white p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between gap-2"><p className="text-xs font-semibold text-[#34463c]">Modelli NVIDIA NIM</p><div className="flex gap-1"><button type="button" disabled={catalogLoading} onClick={() => void refreshModels()} className="rounded-md border border-[#dce5dc] px-2 py-1 text-[10px] font-medium text-[#52685a] disabled:opacity-50">{catalogLoading ? "Aggiorno…" : "Aggiorna"}</button><button type="button" onClick={() => void testNvidia()} className="rounded-md bg-[#e8efe9] px-2 py-1 text-[10px] font-medium text-[#315844]">Test</button></div></div>
            <p className="mb-3 text-[10px] leading-4 text-[#89938e]">Le selezioni vengono salvate nel tuo account. Per gestire la lista personale e i modelli predefiniti usa le impostazioni permanenti.</p><Link href="/settings/ai" className="mb-3 inline-block text-[10px] font-semibold text-[#315844] underline">Apri Impostazioni app → AI e modelli</Link>
            {catalogError && <p role="alert" className="mb-2 text-[10px] text-red-600">{catalogError}</p>}
            {models.length === 0 && !catalogError && <p className="mb-2 text-[10px] text-[#89938e]">Caricamento catalogo…</p>}
            {([
              ["build", "Generazione / codice"],
              ["chat", "Chat"],
              ["vision", "Visione / immagini in input"],
            ] as const).map(([task, label]) => <label key={task} className="mb-2 block text-[10px] font-medium text-[#53645a]">{label}
              <select value={selectedModels[task]} onChange={(event) => updateModel(task, event.target.value)} className="mt-1 h-8 w-full rounded-md border border-[#dce5dc] bg-white px-2 text-[10px]">
                <option value="">Predefinito server</option>
                {models.map((model) => <option key={model} value={model}>{model}</option>)}
              </select>
            </label>)}
            <label className="mb-2 block text-[10px] font-medium text-[#53645a]">Generazione immagini (ID endpoint)
              <input value={selectedModels.image} onChange={(event) => updateModel("image", event.target.value)} placeholder="stabilityai/stable-diffusion-3-medium" className="mt-1 h-8 w-full rounded-md border border-[#dce5dc] px-2 text-[10px]" />
            </label>
            {testStatus && <p role="status" className="mt-2 text-[10px] text-[#52685a]">{testStatus}</p>}
            <p className="mt-2 text-[9px] leading-4 text-[#929d95]">La chiave API resta sul server. Modelli non compatibili con una funzione possono restituire un errore NVIDIA.</p>
          </div>
        </details>
        <button type="button" onClick={onClose} aria-label="Chiudi chat AI" className="rounded p-1 text-[#88938c] hover:bg-white"><X size={15} /></button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 sm:px-5" role="log" aria-live="polite">
        <div className="mx-auto flex max-w-4xl flex-col gap-2">
          {messages.map((message) => (
            <article key={message.id} className={`flex gap-2 ${message.role === "user" ? "flex-row-reverse" : ""}`}>
              <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${message.role === "user" ? "bg-[#dce7dd] text-[#315844]" : "bg-[#214f40] text-white"}`}>
                {message.role === "user" ? <UserRound size={13} /> : <Bot size={13} />}
              </span>
              <div className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-5 ${message.role === "user" ? "bg-[#e6efe7] text-[#34483b]" : "border border-[#e5eae4] bg-white text-[#3d4941]"}`}>
                <p className="whitespace-pre-wrap break-words">{message.content}</p>
                {message.attachments?.map((attachment) => (
                  <p key={attachment.pathname} className="mt-1 flex items-center gap-1 text-[10px] text-[#65766a]">
                    <Paperclip size={11} /> {attachment.name} · {formatSize(attachment.size)}
                  </p>
                ))}
                {message.image && <Image src={message.image} alt="Immagine generata da NVIDIA" width={512} height={512} unoptimized className="mt-2 h-auto max-h-64 w-auto rounded-lg" />}
              </div>
            </article>
          ))}
          {busy && <div className="flex items-center gap-2 pl-8 text-[11px] text-[#7c8980]"><LoaderCircle size={13} className="animate-spin" /> NVIDIA sta preparando una risposta…</div>}
        </div>
      </div>

      {error && <p role="alert" className="mx-3 mb-1 rounded-lg bg-red-50 px-3 py-2 text-[11px] text-red-700 sm:mx-5">{error}</p>}
      {providerError && <p role="alert" className="mx-3 mb-1 rounded-lg bg-red-50 px-3 py-2 text-[11px] text-red-700 sm:mx-5">{providerError}</p>}
      {!providerError && mode === "build" && !configuredProvider && <p className="mx-3 mb-1 text-[10px] text-[#87918b] sm:mx-5">Configura la chiave API del provider selezionato sul server per costruire l&apos;app.</p>}
      {!providerError && mode === "chat" && !nvidiaConfigured && <p className="mx-3 mb-1 text-[10px] text-[#87918b] sm:mx-5">Configura NVIDIA_API_KEY sul server per usare la chat.</p>}
      {attachments.length > 0 && <div className="mx-auto flex w-full max-w-4xl flex-wrap gap-1 px-3 pb-1 sm:px-5">
        {attachments.map((attachment) => <span key={attachment.pathname} className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#dce5dc] bg-white px-2 py-1 text-[10px] text-[#56665b]">
          <Paperclip size={10} /><span className="max-w-40 truncate">{attachment.name}</span><span className="text-[#909a93]">{formatSize(attachment.size)}</span>
          <button type="button" aria-label={`Rimuovi ${attachment.name}`} onClick={() => void removeAttachment(attachment)} className="ml-1 rounded text-[#89938e] hover:text-red-600"><X size={11} /></button>
        </span>)}
      </div>}
      {uploading && <p className="mx-auto w-full max-w-4xl px-3 pb-1 text-[10px] text-[#6d7f72] sm:px-5">Caricamento di {uploading}: {uploadProgress}%</p>}

      <form onSubmit={(event) => void sendMessage(event)} className="mx-auto flex w-full max-w-4xl items-end gap-2 px-3 pb-3 pt-1 sm:px-5">
        <input
          type="file"
          multiple
          className="hidden"
          id={`ai-file-input-${mode}`}
          onChange={(event) => { void addFiles(event.currentTarget.files); event.currentTarget.value = ""; }}
        />
        <label htmlFor={`ai-file-input-${mode}`} title="Allega file di qualsiasi tipo" className={`grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-[#dce5dc] bg-white text-[#62766a] hover:bg-[#f0f5f0] ${(busy || uploading) ? "pointer-events-none opacity-50" : ""}`}><Paperclip size={15} /></label>
        <textarea
          value={inputs[mode]}
          onChange={(event) => setInputs((previous) => ({ ...previous, [mode]: event.target.value }))}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }}
          rows={2}
          maxLength={8000}
          disabled={busy || Boolean(uploading)}
          className="min-h-9 min-w-0 flex-1 resize-y rounded-xl border border-[#dce5dc] bg-white px-3 py-2 text-xs leading-5 focus:border-[#7c9b83] focus:ring-[#7c9b83]/10 disabled:bg-[#f0f2ef]"
          placeholder={mode === "build" ? "Descrivi l'app o la modifica da realizzare…" : "Scrivi una domanda…"}
        />
        <button type="button" disabled={!inputs[mode].trim() || busy || Boolean(uploading) || !nvidiaConfigured} onClick={() => void generateImage()} title={!nvidiaConfigured ? "Configura NVIDIA_API_KEY sul server" : "Genera un'immagine con NVIDIA"} className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-[#dce5dc] bg-white px-2 text-[10px] font-medium text-[#52685a] disabled:opacity-50"><ImagePlus size={14} /><span className="hidden sm:inline">Immagine</span></button>
        <button type="submit" disabled={!inputs[mode].trim() || busy || Boolean(uploading) || (mode === "build" ? !configuredProvider : !nvidiaConfigured)} title={mode === "build" && !configuredProvider ? `Configura la chiave API per ${provider}` : ""} className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-[#214f40] px-3 text-xs font-medium text-white disabled:bg-[#9aada0]">
          {busy ? <LoaderCircle size={13} className="animate-spin" /> : mode === "build" ? <Sparkles size={13} /> : <Send size={13} />}
          <span className="hidden sm:inline">{mode === "build" ? "Crea" : "Invia"}</span>
        </button>
      </form>
      <p className="px-3 pb-2 text-center text-[9px] text-[#89938e] sm:px-5">
        File privati su Cloudflare R2; testo/PDF e immagini supportate possono essere letti entro i limiti NVIDIA.
      </p>
    </section>
  );
}
