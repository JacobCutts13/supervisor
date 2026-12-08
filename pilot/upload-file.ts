// Also embedded in the standalone upload form. Keep this function self-contained.
export async function uploadFile(link: string, file: File) {
  const headers = { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) };
  const options = { method: "POST", credentials: "omit" as const, headers };
  const chunkSize = 2 * 1024 * 1024;
  if (file.size <= chunkSize) return fetch(link, { ...options, body: file });
  const url = new URL(link);
  url.searchParams.set("size", String(file.size));
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  url.searchParams.set("digest", Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join(""));
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    url.searchParams.set("chunk", String(offset / chunkSize));
    const response = await fetch(url, { ...options, body: file.slice(offset, offset + chunkSize) });
    if (!response.ok) return response;
  }
  url.searchParams.set("chunk", "finish");
  return fetch(url, options);
}
