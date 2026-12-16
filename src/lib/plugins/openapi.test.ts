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

 it("executes a parameterized GET on the configured host only",async()=>{
  const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({id:42,title:"Demo"}),{status:200,headers:{"Content-Type":"application/json"}}));
  vi.stubGlobal("fetch",fetchMock);
  const config=parseOpenApiConfig({name:"Demo API",baseUrl:"https://api.demo.example.com/v1",specJson:spec});
  const result=await executeOpenApiOperation(config,"getproduct",{productId:42,locale:"it"},"bearer-token-123");
  expect(result).toEqual({id:42,title:"Demo"});
  expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://api.demo.example.com/v1/products/42?locale=it");
  expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({method:"GET",redirect:"error",headers:{Authorization:"Bearer bearer-token-123"}});
 });
 it("rejects missing and unexpected operation parameters",async()=>{
  const config=parseOpenApiConfig({name:"Demo API",baseUrl:"https://api.demo.example.com/v1",specJson:spec});
  await expect(executeOpenApiOperation(config,"getproduct",{},"bearer-token-123")).rejects.toThrow(/richiesto/);
  await expect(executeOpenApiOperation(config,"getproduct",{productId:1,extra:"x"},"bearer-token-123")).rejects.toThrow(/non previsti/);
 });

});