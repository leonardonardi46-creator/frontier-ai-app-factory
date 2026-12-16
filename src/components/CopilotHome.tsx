"use client";
import { useEffect,useRef,useState,type ChangeEvent,type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight,FileText,LoaderCircle,Paperclip,Plus,Sparkles,X } from "lucide-react";
type Attachment={pathname:string;name:string;size:number;contentType:string};
type ChatMessage={role:"user"|"assistant";content:string;mode?:"chat"|"build";attachments?:Attachment[]};
const MAX_ATTACHMENTS=10,MAX_FILE_SIZE=64*1024*1024;
function formatSize(bytes:number){if(bytes<1024)return bytes+" B";if(bytes<1024**2)return (bytes/1024).toFixed(1)+" KB";return (bytes/1024**2).toFixed(1)+" MB";}
export default function CopilotHome(){
 const router=useRouter(),fileInput=useRef<HTMLInputElement>(null);
 const[prompt,setPrompt]=useState(""),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState(""),[conversationId,setConversationId]=useState(""),[messages,setMessages]=useState<ChatMessage[]>([]),[attachments,setAttachments]=useState<Attachment[]>([]);
 useEffect(()=>{
  const id=new URLSearchParams(window.location.search).get("conversation");if(!id)return;
  fetch("/api/ai/conversations",{cache:"no-store"}).then(async(response)=>{if(!response.ok)throw new Error("Impossibile caricare la cronologia.");return response.json() as Promise<{conversations?:Array<{id:string;messages:ChatMessage[]}>}>;}).then((data)=>{const saved=data.conversations?.find((item)=>item.id===id);if(!saved)throw new Error("Questa conversazione non è disponibile.");setConversationId(saved.id);setMessages(saved.messages);}).catch((reason)=>setError(reason instanceof Error?reason.message:"Errore nel caricamento della cronologia.")).catch(()=>undefined);
 },[]);
 async function deleteRemoteAttachment(pathname:string){await fetch("/api/ai/attachments",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({pathname})}).catch(()=>undefined);}
 function newConversation(){void Promise.all(attachments.map((item)=>deleteRemoteAttachment(item.pathname)));setAttachments([]);setConversationId("");setMessages([]);setPrompt("");setError("");router.replace("/copilot");}
 async function uploadFiles(event:ChangeEvent<HTMLInputElement>){
  const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value="";if(!files.length)return;
  if(attachments.length+files.length>MAX_ATTACHMENTS){setError("Puoi allegare al massimo 10 file per messaggio.");return;}
  setUploading(true);setError("");
  try{const uploaded:Attachment[]=[];for(const file of files){if(file.size>MAX_FILE_SIZE)throw new Error(file.name+" supera il limite di 64 MiB.");const response=await fetch("/api/ai/attachments?size="+file.size+"&name="+encodeURIComponent(file.name),{method:"POST",headers:{"Content-Type":file.type||"application/octet-stream"},body:file});const result=await response.json() as Attachment&{error?:string};if(!response.ok)throw new Error(result.error||"Caricamento non riuscito per "+file.name);uploaded.push(result);}setAttachments((previous)=>[...previous,...uploaded]);}catch(reason){setError(reason instanceof Error?reason.message:"Caricamento allegato non riuscito.");}finally{setUploading(false);}
 }
 async function removeAttachment(pathname:string){setAttachments((previous)=>previous.filter((item)=>item.pathname!==pathname));await deleteRemoteAttachment(pathname);}
 async function sendToCopilot(event:FormEvent){
  event.preventDefault();const message=prompt.trim();if(!message||busy||uploading)return;
  if(new URLSearchParams(window.location.search).has("conversation")&&!conversationId){setError("Attendi il ripristino della conversazione prima di inviare un altro messaggio.");return;}
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/ai/copilot",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({message,conversationId:conversationId||undefined,attachments})});
   const result=await response.json().catch(()=>({})) as {intent?:"chat"|"build";conversationId?:string;projectId?:string;message?:string;error?:string};
   if(!response.ok||!result.conversationId||!result.message||!result.intent)throw new Error(result.error||"Copilot non disponibile ("+response.status+")");
   if(result.intent==="build"&&result.projectId){setAttachments([]);router.push("/projects/"+result.projectId);return;}
   setConversationId(result.conversationId);setMessages((previous)=>[...previous,{role:"user",content:message,mode:"chat",attachments}, {role:"assistant",content:result.message!,mode:"chat"}]);
   setAttachments([]);router.replace("/copilot?conversation="+result.conversationId);setPrompt("");
  }catch(reason){setError(reason instanceof Error?reason.message:"Non è stato possibile inviare il messaggio.");}finally{setBusy(false);}
 }
 return <main className="frontier-app-shell flex h-[100dvh] flex-col overflow-hidden bg-[#080d18] text-[#edf2ed]">
  <header className="z-20 flex shrink-0 items-center justify-between border-b border-white/[.08] bg-[#0b1425] px-4 py-3 sm:px-6"><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#62e9f4] to-[#8b5cf6] text-[#08111c]"><Sparkles size={18}/></span><div><p className="text-sm font-semibold tracking-wide">FRONTIER COPILOT</p><p className="text-[10px] text-[#91a5c2]">Un&apos;unica chat per parlare e creare applicazioni</p></div></div><div className="flex items-center gap-2"><Link href="/settings/plugins" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#8cefff]">Plugin</Link>{conversationId&&<button type="button" onClick={newConversation} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-[#b8c7dc] hover:bg-white/5"><Plus size={14}/> Nuova chat</button>}</div></header>
  <section className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 py-8 sm:px-8"><div className="w-full max-w-3xl">
   <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-[#62e9f4]/20 bg-[#10283a] text-[#62e9f4] shadow-[0_0_70px_rgba(98,233,244,.10)]"><Sparkles size={25}/></div>
   <p className="mt-5 text-center text-[10px] font-bold uppercase tracking-[.22em] text-[#62e9f4]">FRONTIER AI WORKSPACE</p><h1 className="mt-3 text-center text-3xl font-semibold tracking-[-.05em] sm:text-5xl">Di cosa hai bisogno?</h1>
   <p className="mx-auto mt-3 max-w-lg text-center text-sm leading-6 text-[#91a5c2]">Fai una domanda o descrivi un&apos;app da creare o modificare. Copilot riconosce automaticamente la richiesta: non devi scegliere tra Chat e Builder.</p>
   {messages.length>0&&<div className="mt-8 space-y-4" aria-label="Cronologia conversazione">{messages.map((item,index)=><div key={index} className={`flex ${item.role==="user"?"justify-end":"justify-start"}`}><div className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-6 ${item.role==="user"?"bg-[#16465b] text-white":"border border-white/10 bg-[#101a2d] text-[#dce7f5]"}`}><p className="whitespace-pre-wrap">{item.content}</p>{item.attachments?.length? <div className="mt-2 flex flex-wrap gap-2">{item.attachments.map((file)=><span key={file.pathname} className="inline-flex items-center gap-1 rounded-lg bg-black/20 px-2 py-1 text-[10px]"><FileText size={12}/>{file.name}</span>)}</div>:null}</div></div>)}</div>}
   <form onSubmit={sendToCopilot} className="mt-8 rounded-2xl border border-[#263650] bg-[#101a2d] p-3 shadow-[0_24px_80px_rgba(0,0,0,.25)] sm:p-5">
    <label htmlFor="frontier-copilot-prompt" className="sr-only">Messaggio per FRONTIER Copilot</label><textarea id="frontier-copilot-prompt" required value={prompt} onChange={(event)=>setPrompt(event.target.value)} maxLength={8000} rows={4} placeholder="Scrivi un messaggio… chiedi qualcosa o descrivi l’app che vuoi realizzare." className="w-full resize-y rounded-xl border border-[#344560] bg-[#0b1425] px-3 py-3 text-sm leading-6 text-white outline-none placeholder:text-[#65758d] focus:border-[#62e9f4]/60"/>
    <input ref={fileInput} type="file" multiple hidden accept="image/png,image/jpeg,image/webp,application/pdf,text/*,.csv,.json,.md,.txt,.ts,.tsx,.js,.jsx,.css,.html,.xml,.yaml,.yml,.sql,.py" onChange={uploadFiles}/>
    {attachments.length>0&&<div className="mt-3 flex flex-wrap gap-2">{attachments.map((file)=><span key={file.pathname} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-white/10 bg-[#0b1425] px-2 py-1.5 text-[10px]"><FileText size={13} className="shrink-0 text-[#62e9f4]"/><span className="max-w-40 truncate">{file.name}</span><span className="text-[#71839e]">{formatSize(file.size)}</span><button type="button" onClick={()=>void removeAttachment(file.pathname)} aria-label={"Rimuovi "+file.name} className="text-[#91a5c2]"><X size={13}/></button></span>)}</div>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><button type="button" onClick={()=>fileInput.current?.click()} disabled={uploading||attachments.length>=MAX_ATTACHMENTS} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-[10px] text-[#b8c7dc] disabled:opacity-40"><Paperclip size={14}/>{uploading?"Caricamento…":"Allega file o immagine"}</button><p className="text-[10px] text-[#71839e]">Chat, codice e progetti</p></div><span className="text-[10px] tabular-nums text-[#71839e]">{prompt.length}/8000</span></div>
    {error&&<p role="alert" className="mt-3 rounded-lg border border-red-400/20 bg-red-400/[.07] px-3 py-2 text-xs text-red-200">{error}</p>}
    <button type="submit" disabled={!prompt.trim()||busy||uploading} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0ea5c6] to-[#6754dc] text-sm font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">{busy?<><LoaderCircle size={17} className="animate-spin"/> FRONTIER sta pensando…</>:<>Invia a FRONTIER Copilot <ArrowUpRight size={17}/></>}</button>
   </form>
   <div className="mt-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">Chat intelligente</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Domande, spiegazioni, analisi e pianificazione.</p></div><div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">App Builder</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Crea e modifica applicazioni con anteprima interattiva.</p></div><div className="rounded-xl border border-white/[.07] bg-white/[.025] p-3"><p className="text-xs font-semibold text-[#dce7f5]">File e contesto</p><p className="mt-1 text-[10px] leading-4 text-[#8293aa]">Allega immagini, PDF e codice alle conversazioni.</p></div></div>
  </div></section>
 </main>;
}