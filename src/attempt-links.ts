import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
const grantSchema = z.object({ userId: z.string().regex(/^[a-f0-9]{64}$/), moduleIds: z.array(z.uuid()).min(1).max(12), expires: z.number().int() }).strict();
export function attemptLink(origin: string, key: string, userId: string, moduleIds: string[]) {
  const payload = Buffer.from(JSON.stringify({ userId, moduleIds, expires: Date.now() + 30 * 60_000 })).toString("base64url");
  const signature = createHmac("sha256", key).update("attempt-events:" + payload).digest("hex");
  return new URL("/api/attempt-events?grant=" + payload + "." + signature, origin).toString();
}
export function verifyAttemptGrant(value: string | null, key: string) {
  const match = value?.match(/^([a-zA-Z0-9_-]{1,2048})\.([a-f0-9]{64})$/);
  if (!match || !key) return null;
  const signature = createHmac("sha256", key).update("attempt-events:" + match[1]).digest();
  if (!timingSafeEqual(signature, Buffer.from(match[2], "hex"))) return null;
  try { const grant = grantSchema.parse(JSON.parse(Buffer.from(match[1], "base64url").toString())); return grant.expires > Date.now() ? grant : null; } catch { return null; }
}
