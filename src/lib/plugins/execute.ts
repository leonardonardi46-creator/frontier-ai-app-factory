import "server-only";
import { decryptPluginCredential } from "@/lib/plugins/crypto";
import { executeOpenApiOperation } from "@/lib/plugins/openapi";
type Connection = { userId:string; provider:string; encryptedCredential:string; metadata:unknown };
function obj(value:unknown):Record<string,unknown>{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};}
async function github(token:string,url:string){
 const response=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal:AbortSignal.timeout(20000)});
 const body=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error("GitHub ha risposto con HTTP "+response.status);
 return body;
}
export async function executePluginAction(connection:Connection,action:string,input:unknown){
 const token=await decryptPluginCredential(connection.encryptedCredential,connection.userId), args=obj(input);
 if(connection.provider==="openapi")return executeOpenApiOperation(connection.metadata,action,input,token);
 if(connection.provider==="github"){
  if(action==="list_repositories"){
   const data=await github(token,"https://api.github.com/user/repos?sort=updated&per_page=30");
   return Array.isArray(data)?data.map((v)=>{const r=obj(v);return{name:r.full_name,description:r.description,private:r.private,url:r.html_url,defaultBranch:r.default_branch,updatedAt:r.updated_at};}):[];
  }
  const owner=String(args.owner||""),repo=String(args.repo||"");
  if(!/^[A-Za-z0-9_.-]{1,100}$/.test(owner)||!/^[A-Za-z0-9_.-]{1,100}$/.test(repo))throw new Error("Indica owner e repo validi.");
  if(action==="list_issues"){
   const data=await github(token,"https://api.github.com/repos/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repo)+"/issues?state=open&per_page=30");
   return Array.isArray(data)?data.map((v)=>{const r=obj(v);return{number:r.number,title:r.title,state:r.state,url:r.html_url,labels:r.labels};}):[];
  }
  if(action==="read_file"){
   const path=String(args.path||"");
   if(!path||path.length>500||path.startsWith("/")||path.split("/").some((part)=>part===".."))throw new Error("Percorso file non valido.");
   const data=obj(await github(token,"https://api.github.com/repos/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repo)+"/contents/"+path.split("/").map(encodeURIComponent).join("/")));
   if(data.type!=="file"||typeof data.content!=="string")throw new Error("Il percorso non identifica un file testuale.");
   const binary=atob(data.content.replace(/\s/g,"")),bytes=Uint8Array.from(binary,(c)=>c.charCodeAt(0));
   return{path:data.path,sha:data.sha,url:data.html_url,content:new TextDecoder().decode(bytes).slice(0,30000)};
  }
 }
 if(connection.provider==="dropbox"&&action==="list_files"){
  const path=typeof args.path==="string"?args.path.slice(0,1000):"";
  const response=await fetch("https://api.dropboxapi.com/2/files/list_folder",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({path,recursive:false,limit:100}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error("Dropbox ha risposto con HTTP "+response.status);
  const data=obj(await response.json().catch(()=>({})));
  return Array.isArray(data.entries)?data.entries.map((v)=>{const r=obj(v);return{name:r.name,path:r.path_display,type:r[".tag"],modifiedAt:r.server_modified,size:r.size};}):[];
 }
 if(connection.provider==="shopify"){
  const metadata=obj(connection.metadata),shop=typeof metadata.shopDomain==="string"?metadata.shopDomain:"";
  if(!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop))throw new Error("Dominio Shopify non valido.");
  const shopify=async(resource:string)=>{const response=await fetch("https://"+shop+"/admin/api/2026-10/"+resource,{headers:{"X-Shopify-Access-Token":token,Accept:"application/json"},signal:AbortSignal.timeout(20000)});if(!response.ok)throw new Error("Shopify ha risposto con HTTP "+response.status);return response.json() as Promise<Record<string,unknown>>;};
  if(action==="list_products"){const data=await shopify("products.json?limit=50");return Array.isArray(data.products)?data.products.map((v)=>{const r=obj(v);return{id:r.id,title:r.title,status:r.status,vendor:r.vendor,productType:r.product_type,handle:r.handle};}):[];}
  if(action==="list_orders"){const data=await shopify("orders.json?status=any&limit=50");return Array.isArray(data.orders)?data.orders.map((v)=>{const r=obj(v);return{id:r.id,name:r.name,financialStatus:r.financial_status,fulfillmentStatus:r.fulfillment_status,total:r.total_price,currency:r.currency,createdAt:r.created_at};}):[];}
 }
 throw new Error("Azione non supportata per questo connettore.");
}
export async function validatePluginCredential(provider:string,token:string,shopDomain?:string){
 if(provider==="github"){
  const response=await fetch("https://api.github.com/user",{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error("Token GitHub non valido o senza accesso al profilo.");
  const data=obj(await response.json());return{accountLabel:String(data.login||"GitHub account"),metadata:{login:String(data.login||"")}};
 }
 if(provider==="dropbox"){
  const response=await fetch("https://api.dropboxapi.com/2/users/get_current_account",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error("Token Dropbox non valido o senza accesso all'account.");
  const data=obj(await response.json()),name=obj(data.name);return{accountLabel:String(name.display_name||data.email||"Dropbox account"),metadata:{email:String(data.email||"")}};
 }
 if(provider==="shopify"){
  if(!shopDomain||!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shopDomain))throw new Error("Inserisci il dominio negozio, ad esempio nome.myshopify.com.");
  const response=await fetch("https://"+shopDomain+"/admin/api/2026-10/shop.json",{headers:{"X-Shopify-Access-Token":token,Accept:"application/json"},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error("Token Shopify non valido o privo di accesso al negozio.");
  const data=obj(await response.json()),shop=obj(data.shop);return{accountLabel:String(shop.name||shopDomain),metadata:{shopDomain,email:String(shop.email||"")}};
 }
 throw new Error("Connettore non supportato.");
}