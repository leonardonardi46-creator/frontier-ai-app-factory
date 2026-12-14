import {describe,expect,it} from "vitest";
import {decryptPluginCredential,encryptPluginCredential} from "@/lib/plugins/crypto";
const key="a".repeat(64);
describe("plugin credential encryption",()=>{
 it("encrypts and decrypts with AES-GCM",async()=>{const value=await encryptPluginCredential("sensitive-token",key);expect(value).not.toContain("sensitive-token");expect(await decryptPluginCredential(value,key)).toBe("sensitive-token");});
 it("uses a fresh IV",async()=>{const a=await encryptPluginCredential("same-token",key),b=await encryptPluginCredential("same-token",key);expect(a).not.toBe(b);});
 it("rejects tampered ciphertext",async()=>{const parts=(await encryptPluginCredential("secret",key)).split(".");parts[2]=parts[2].slice(0,-2)+"AA";await expect(decryptPluginCredential(parts.join("."),key)).rejects.toThrow();});
 it("rejects invalid key material",async()=>{await expect(encryptPluginCredential("token","bad")).rejects.toThrow(/64 hexadecimal/);});
});