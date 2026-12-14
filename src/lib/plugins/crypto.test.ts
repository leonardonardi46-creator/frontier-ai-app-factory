import {describe,expect,it} from "vitest";
import {decryptPluginCredential,encryptPluginCredential} from "@/lib/plugins/crypto";
const key="a".repeat(64);
describe("plugin credential encryption",()=>{
 it("encrypts and decrypts with AES-GCM",async()=>{const value=await encryptPluginCredential("sensitive-token","user-1",key);expect(value).not.toContain("sensitive-token");expect(await decryptPluginCredential(value,"user-1",key)).toBe("sensitive-token");});
 it("uses a fresh IV",async()=>{const a=await encryptPluginCredential("same-token","user-1",key),b=await encryptPluginCredential("same-token","user-1",key);expect(a).not.toBe(b);});
 it("rejects tampered ciphertext",async()=>{const parts=(await encryptPluginCredential("secret","user-1",key)).split(".");parts[2]=parts[2].slice(0,-2)+"AA";await expect(decryptPluginCredential(parts.join("."),"user-1",key)).rejects.toThrow();});
 it("rejects ciphertext bound to a different account",async()=>{const value=await encryptPluginCredential("secret","user-1",key);await expect(decryptPluginCredential(value,"user-2",key)).rejects.toThrow();});
 it("rejects invalid key material",async()=>{await expect(encryptPluginCredential("token","user-1","bad")).rejects.toThrow(/64 hexadecimal/);});
});