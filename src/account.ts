import { list } from "@vercel/blob";

export function deletionMarker(userId: string) {
  if (!/^[a-f0-9]{64}$/.test(userId)) throw Error("Invalid user ID");
  return "deleted/" + userId;
}

export async function accountDeleted(userId: string) {
  const prefix = deletionMarker(userId);
  const page = await list({ prefix, limit: 1 });
  return page.blobs.some(blob => blob.pathname === prefix);
}
