import { createHmac, timingSafeEqual } from "node:crypto";

export type SourceAction = "upload" | "read" | "stage" | "figure";
export type SourceGrant = {
  userId: string;
  id: string;
  action: SourceAction;
  expires: number;
  figure?: { page: number; offset: number };
  expected?: { size: number; digest: string };
};

export function sourceLink(
  origin: string,
  key: string,
  userId: string,
  id: string,
  action: SourceAction,
  expected?: SourceGrant["expected"],
  figure?: SourceGrant["figure"],
) {
  // Older deployments verify this signed wire key.
  const grant = {
    owner: userId,
    id,
    action,
    expected,
    figure,
    expires: Date.now() + 30 * 60 * 1000,
  };
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
  const signature = createHmac("sha256", key)
    .update("source:" + payload)
    .digest("hex");
  const url = new URL("/api/source", origin);
  url.searchParams.set("grant", payload + "." + signature);
  return url.toString();
}

export function verifySourceGrant(
  grant: string | null,
  key: string,
): SourceGrant | null {
  const match = grant?.match(/^([a-zA-Z0-9_-]{1,512})\.([a-f0-9]{64})$/);
  if (!match || !key) return null;
  const expected = createHmac("sha256", key)
    .update("source:" + match[1])
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(match[2], "hex"))) return null;
  try {
    const data = JSON.parse(
      Buffer.from(match[1], "base64url").toString(),
    ) as Omit<SourceGrant, "userId"> & { userId?: string; owner?: string };
    // Links issued before the rename are valid until their signed expiry.
    const userId = data.userId ?? data.owner;
    if (
      typeof userId !== "string" ||
      !/^[a-f0-9]{64}$/.test(userId) ||
      !/^[a-f0-9-]{36}$/.test(data.id) ||
      !["upload", "read", "stage", "figure"].includes(data.action) ||
      !Number.isSafeInteger(data.expires) ||
      data.expires <= Date.now()
    )
      return null;
    return { userId, id: data.id, action: data.action, expires: data.expires, expected: data.expected, figure: data.figure };
  } catch {
    return null;
  }
}
