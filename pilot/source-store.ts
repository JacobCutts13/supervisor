import { createHash } from "node:crypto";
import { get, list, put } from "@vercel/blob";
import { extractPages, maxPdfBytes } from "./source-pdf.js";

export type SourceFile = { title: string; pageCount: number; digest: string; format?: "text" };
export type SourceStore = {
  saveText?(userId: string, id: string, title: string, content: string): Promise<SourceFile>;
  listIds(userId: string): Promise<string[]>;
  getFile(
    userId: string,
    id: string,
  ): Promise<{ file: SourceFile; bytes: Uint8Array } | null>;
  saveFile(
    userId: string,
    id: string,
    title: string,
    bytes: Uint8Array,
  ): Promise<SourceFile>;
};

async function readManifest(path: string): Promise<SourceFile | null> {
  const blob = await get(path, { access: "private", useCache: false });
  if (!blob) return null;
  if (blob.statusCode !== 200) throw Error("Could not load the source.");
  return (await new Response(blob.stream).json()) as SourceFile;
}

export const sourceStore: SourceStore = {
  async listIds(userId) {
    const prefix = `sources/${userId}/`;
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor });
      for (const blob of page.blobs) {
        const match = /^([0-9a-f-]{36})\.json$/.exec(
          blob.pathname.slice(prefix.length),
        );
        if (match) ids.push(match[1]);
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return ids;
  },
  async getFile(userId, id) {
    const base = `sources/${userId}/${id}`;
    const file = await readManifest(base + ".json");
    if (!file) return null;
    const blob = await get(`${base}/${file.digest}.${file.format === "text" ? "txt" : "pdf"}`, {
      access: "private",
      useCache: false,
    });
    if (!blob || blob.statusCode !== 200)
      throw Error("Could not load the original PDF.");
    return {
      file,
      bytes: new Uint8Array(await new Response(blob.stream).arrayBuffer()),
    };
  },
  async saveText(userId, id, title, content) {
    const bytes = Buffer.from(content, "utf8");
    if (!title.trim() || title.length > 160 || !content.trim() || bytes.length > 256 * 1024)
      throw Error("Choose a title and nonempty text under 256 KiB.");
    const digest = createHash("sha256").update(bytes).digest("hex");
    const base = `sources/${userId}/${id}`;
    const matches = (file: SourceFile) => file.format === "text" && file.digest === digest && file.title === title;
    const existing = await readManifest(base + ".json");
    if (existing) {
      if (!matches(existing)) throw Error("This source already contains different content.");
      return existing;
    }
    const file: SourceFile = { title, pageCount: 0, digest, format: "text" };
    await put(`${base}/${digest}.txt`, bytes, {
      access: "private", contentType: "text/plain; charset=utf-8", addRandomSuffix: false, allowOverwrite: true,
    });
    try {
      await put(base + ".json", JSON.stringify(file), {
        access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: false,
      });
    } catch (error) {
      const winner = await readManifest(base + ".json");
      if (winner && matches(winner)) return winner;
      throw error;
    }
    return file;
  },
  async saveFile(userId, id, title, bytes) {
    if (bytes.length > maxPdfBytes) throw Error("Choose a PDF under 16 MiB.");
    const base = `sources/${userId}/${id}`;
    const digest = createHash("sha256").update(bytes).digest("hex");
    const existing = await readManifest(base + ".json");
    if (existing) {
      if (existing.format === "text" || existing.digest !== digest)
        throw Error("This upload already contains a different file.");
      return existing;
    }
    const pages = await extractPages(bytes);
    const file: SourceFile = { title, pageCount: pages.length, digest };
    // Publish the manifest last. A retry with identical bytes writes the same original.
    await put(`${base}/${digest}.pdf`, Buffer.from(bytes), {
      access: "private",
      contentType: "application/pdf",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    try {
      await put(base + ".json", JSON.stringify(file), {
        access: "private",
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: false,
      });
    } catch (error) {
      const winner = await readManifest(base + ".json");
      if (winner?.format !== "text" && winner?.digest === digest) return winner;
      if (winner) throw Error("This upload already contains a different file.");
      throw error;
    }
    return file;
  },
};
