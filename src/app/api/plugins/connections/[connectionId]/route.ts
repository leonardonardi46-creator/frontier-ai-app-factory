import { NextResponse } from "next/server";
import { getCurrentUser,isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError,forbidden,unauthorized } from "@/lib/http";
type Context={params:Promise<{connectionId:string}>};
export async function DELETE(request:Request,{params}:Context){
 if(!isSameOrigin(request))return forbidden();const user=await getCurrentUser();if(!user)return unauthorized();
 try{const {connectionId}=await params,db=getDb(),connection=await db.pluginConnection.findFirst({where:{id:connectionId,userId:user.id},select:{id:true,provider:true}});
 if(!connection)return NextResponse.json({error:"Connessione non trovata."},{status:404});
 await db.$transaction([db.pluginAuditLog.create({data:{userId:user.id,provider:connection.provider,action:"disconnect",outcome:"success",details:{connectionId}}}),db.pluginConnection.delete({where:{id:connection.id}})]);
 return NextResponse.json({success:true});}catch(error){return apiError(error);}
}