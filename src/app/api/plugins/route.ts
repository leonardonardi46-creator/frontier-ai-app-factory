import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PLUGIN_CATALOG } from "@/lib/plugins/catalog";
import { unauthorized } from "@/lib/http";
export const dynamic="force-dynamic";
export async function GET(){
 const user=await getCurrentUser();if(!user)return unauthorized();
 const connections=await getDb().pluginConnection.findMany({where:{userId:user.id},select:{id:true,provider:true,accountLabel:true,metadata:true,createdAt:true,updatedAt:true},orderBy:{updatedAt:"desc"}});
 return NextResponse.json({encryptionConfigured:/^[a-fA-F0-9]{64}$/.test(process.env.PLUGIN_ENCRYPTION_KEY||""),plugins:PLUGIN_CATALOG,connections});
}