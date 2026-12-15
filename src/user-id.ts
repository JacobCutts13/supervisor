import { createHash } from "node:crypto";

export function deriveUserId(subject: string, issuer?: string) {
  const identity = issuer === undefined ? subject : JSON.stringify([issuer, subject]);
  return createHash("sha256").update(identity).digest("hex");
}
