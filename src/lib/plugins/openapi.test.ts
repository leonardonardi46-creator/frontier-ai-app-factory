import { afterEach,describe,expect,it,vi } from "vitest";
import { executeOpenApiOperation,openApiToolParameters,parseOpenApiConfig } from "@/lib/plugins/openapi";
const spec=JSON.stringify({openapi:"3.0.3",info:{title:"Demo",version:"1"},paths:{"/products/{productId}":{get:{operationId:"getProduct",summary:"Leggi prodotto",parameters:[{name:"productId",in:"path",required:true,schema:{type:"integer"}},{name:"locale",in:"query",schema:{type:"string"}}]}}, "/health":{post:{operationId:"writeHealth"}}}});
describe("custom OpenAPI read-only connector",()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it("parses OpenAPI 3 GET operations and exposes only scalar parameters",()=>{
  const config=parseOpenApiConfig({name:"Demo API",baseUrl:"https://api.demo.example.com/v1",specJson:spec});
  expect(config.operations).toHaveLength(1);
  expect(config.operations[0].id).toBe("getproduct");
  expect(openApiToolParameters(config.operations[0])).toMatchObject({required:["productId"],additionalProperties:false});
 });
 it("rejects insecure, local and IP destinations",()=>{
  for(const baseUrl of ["http://api.example.com","https://127.0.0.1","https://localhost","https://service.internal"])expect(()=>parseOpenApiConfig({name:"Demo",baseUrl,specJson:spec})).toThrow();
 });
 it("rejects a spec without GET operations",()=>{
  expect(()=>parseOpenApiConfig({name:"Demo",baseUrl:"https://api.demo.example.com",specJson:JSON.stringify({openapi:"3.0.0",paths:{"/write":{post:{operationId:"write"}}}})})).toThrow(/GET/);
 });
 it("rejects path traversal and external URL paths",()=>{
  const invalid=JSON.stringify({openapi:"3.0.0",paths:{"/../admin":{get:{operationId:"admin"}}}});
  expect(()=>parseOpenApiConfig({name:"Demo",baseUrl:"https://api.demo.example.com",specJson:invalid})).toThrow();
 });
 it("never executes non-GET operations",async()=>{
  const config=parseOpenApiConfig({name:"Demo",baseUrl:"https://api.demo.example.com",specJson:spec});
  await expect(executeOpenApiOperation(config,"writeHealth",{}, "bearer-token-123")).rejects.toThrow(/non autorizzata/);
 });
});