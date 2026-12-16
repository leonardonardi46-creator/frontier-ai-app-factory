import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser,isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError,forbidden,readJson,unauthorized } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { executePluginAction } from "@/lib/plugins/execute";
import { getPluginDefinition } from "@/lib/plugins/catalog";
import { readStoredOpenApiConfig } from "@/lib/plugins/openapi";
const schema=z.object({connectionId:z.string().min(1).max(64),action:z.string().min(1).max(80),input:z.record(z.string(),z.unknown()).default({})}).strict();
export async function POST(request:Request){
 if(!isSameOrigin(request))return forbidden();const user=await getCurrentUser();if(!user)return unauthorized();
 const limited=await enforceRateLimit(request,"plugin-action",30,600,user.id);if(limited)return limited;
 try{const input=schema.parse(await readJson(request)),db=getDb(),connection=await db.pluginConnection.findFirst({where:{id:input.connectionId,userId:user.id},select:{id:true,userId:true,provider:true,encryptedCredential:true,metadata:true}});
 if(!connection)return NextResponse.json({error:"Connessione non trovata."},{status:404});
 const definition=getPluginDefinition(connection.provider);
 const allowed=connection.provider==="openapi"
  ? readStoredOpenApiConfig(connection.metadata).operations.some((operation)=>operation.id===input.action)
  : Boolean(definition?.actions.some((action)=>action.id===input.action));
 if(!allowed)return NextResponse.json({error:"Azione non autorizzata per questo connettore."},{status:400});
 let result: unknown;
 try {
  result = await executePluginAction(connection,input.action,input.input);
  await db.pluginAuditLog.create({data:{userId:user.id,provider:connection.provider,action:input.action,outcome:"success",details:{connectionId:connection.id}}});
 } catch(error) {
  await db.pluginAuditLog.create({data:{userId:user.id,provider:connection.provider,action:input.action,outcome:"error",details:{connectionId:connection.id}}}).catch(()=>undefined);
  return apiError(error);
 }
 return NextResponse.json({result});
 }catch(error){return apiError(error);}
}