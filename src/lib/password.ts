import "server-only";
import { getDb } from "@/lib/db";

const BCRYPT_COST = 12;

/**
 * Hash passwords inside PostgreSQL rather than in the Worker isolate.
 * bcryptjs is CPU-heavy JavaScript and can exceed Cloudflare Workers' CPU
 * budget. pgcrypto produces standard bcrypt hashes compatible with existing
 * stored hashes and bcrypt tooling.
 */
export async function hashPassword(password: string): Promise<string> {
  const rows = await getDb().$queryRaw<Array<{ passwordHash: string }>>`
    SELECT crypt(${password}, gen_salt('bf', ${BCRYPT_COST})) AS "passwordHash"
  `;
  const passwordHash = rows[0]?.passwordHash;
  if (!passwordHash) throw new Error("PostgreSQL did not return a password hash");
  return passwordHash;
}

/** Verify both newly-created and legacy bcrypt hashes in PostgreSQL. */
export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  const rows = await getDb().$queryRaw<Array<{ valid: boolean }>>`
    SELECT crypt(${password}, ${passwordHash}) = ${passwordHash} AS valid
  `;
  return rows[0]?.valid === true;
}
