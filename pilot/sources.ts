import { attemptLink } from "./attempt-links.js";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { createHash, createHmac, randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { artworkPages, extractPdf, normalizeQuote } from "./source-pdf.js";
import { sourceLink } from "./source-links.js";
import { sourceStore, type SourceStore } from "./source-store.js";

import { searchKnowledge } from "./search.js";
import type { ModuleLibrary } from "./modules.js";
import type { Store } from "./server.js";

type Ref = {
  knowledgeSourceId: string;
  anchor?: { type: "pdf"; page: number };
  snippet?: string;
};

export const pdfAnchor = z.object({ type: z.literal("pdf"), page: z.number().int().positive(), endPage: z.number().int().positive().optional() }).strict();
type PdfAnchor = z.infer<typeof pdfAnchor>;

export function createSourceAccess(
  userId: string,
  key: string,
  origin: string,
  store: SourceStore = sourceStore,
) {
  async function read(id: string) {
    if (!z.uuid().safeParse(id).success)
      throw Error("Invalid knowledgeSourceId.");
    const source = await store.getFile(userId, id);
    if (!source)
      throw Error(
        "Source unavailable. Complete the upload or choose a source you own.",
      );
    return {
      bytes: source.bytes,
      title: source.file.title,
      ...(source.file.format === "text" ? { pages: [Buffer.from(source.bytes).toString("utf8")], outline: [], figures: [], layouts: [] } : await extractPdf(source.bytes)),
      format: source.file.format,
    };
  }
  function pagesFrom(source: Awaited<ReturnType<typeof read>>, startPage: number, anchor?: PdfAnchor) {
    const endPage = anchor ? anchor.endPage ?? anchor.page : source.pages.length;
    if (anchor && (source.format === "text" || anchor.page > endPage || endPage > source.pages.length || startPage < anchor.page || startPage > endPage)) throw Error("Choose an inclusive range within the original PDF.");
    if (source.format === "text") {
      if (startPage !== 1) throw Error("Text sources have no PDF pages.");
      return { title: source.title, content: source.pages[0], provenance: "Agent-supplied text", pages: [] as { page: number; text: string }[] };
    }
    if (
      !Number.isInteger(startPage) ||
      startPage < 1 ||
      startPage > source.pages.length
    ) {
      throw Error("Choose a page in the original PDF.");
    }
    const pages: { page: number; text: string }[] = [];
    let characters = 0;
    let page = startPage;
    for (; page <= endPage && pages.length < 5; page++) {
      const text = source.pages[page - 1];
      if (pages.length && characters + text.length > 32000) break;
      pages.push({ page, text });
      characters += text.length;
    }
    return {
      layoutInRange(first: number, last: number, raw: string) {
        const pages = source.pages.slice(first - 1,last);
        if (pages.join("\n\n") !== raw) return [];
        const blocks = [];
        let base = 0;
        for (const [i,text] of pages.entries()) {
          const layout = source.layouts[first - 1 + i];
          if (text && !layout.length) {
            blocks.push({ start: base, end: base + text.length, kind: "p" as const, indent: 0, cells: undefined });
          }
          for (const block of layout) {
            const previous = blocks.at(-1);
            if (previous?.kind === "p" && block.kind === "p" && block.start === 0 && /^[a-z]/.test(text) && !/[.!?:]$/.test(raw.slice(previous.end-1,previous.end))) previous.end = base + block.end;
            else blocks.push({ ...block, start: base + block.start, end: base + block.end, spaces: block.spaces?.map(([at, extra]): [number,number] => [base + at,extra]), cells: block.cells?.map(cell => cell + base) });
          }
          base += text.length + 2;
        }
        return blocks;
      },
      figuresInRange: async (first: number, last: number) => {
        const starts = [0];
        for (const text of source.pages.slice(first - 1, last)) starts.push(starts.at(-1)! + text.length + 2);
        const captioned = source.figures.filter(f => f.page >= first && f.page <= last);
        const standalone = await artworkPages(source.bytes, first, last, new Set(captioned.map(f => f.page)));
        const ambiguous = source.layouts.slice(first - 1,last).flatMap((blocks,i) => !blocks.length && source.pages[first - 1 + i] ? [first + i] : []);
        return [...captioned, ...Array.from(new Set([...standalone,...ambiguous])).map(page => ({ page, offset: -1, label: `Page ${page}` }))]
          .sort((a,b) => a.page - b.page || a.offset - b.offset).map(f => ({
          ...f, offset: starts[f.page - first] + Math.max(0, f.offset), pageOffset: f.offset,
        }));
      },
      title: source.title,
      pageCount: source.pages.length,
      ...(!anchor && startPage === 1 && source.outline.length > 0 && { outline: source.outline }),
      pages,
      ...(page <= endPage ? { nextPage: page } : {}),
    };
  }
  return {
    origin,
    userId,
    attemptEvents: (moduleIds: string[]) => attemptLink(origin, key, userId, moduleIds),
    noteWidgetKey: createHmac("sha256", key).update("module-note-widget:" + userId).digest("hex"),
    async search(query: string, library?: ModuleLibrary) {
      return searchKnowledge(
        userId,
        query,
        await store.listIds(userId).catch(() => undefined),
        read,
        library,
        (id, page) =>
          sourceLink(origin, key, userId, id, "read") + (page > 0 ? "#page=" + page : ""),
      );
    },
    async createText(title: string, content: string) {
      if (!title.trim() || title.length > 160 || !content.trim() || Buffer.from(content, "utf8").toString("utf8") !== content || Buffer.byteLength(content, "utf8") > 256 * 1024)
        throw Error("Choose a title and nonempty text under 256 KiB.");
      if (!store.saveText) throw Error("Text source storage unavailable.");
      const hash = createHash("sha256").update(JSON.stringify([userId, title, content])).digest("hex");
      const knowledgeSourceId = `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
      await store.saveText(userId, knowledgeSourceId, title, content);
      return { knowledgeSourceId, title, provenance: "Agent-supplied text; linked originals have not been fetched or verified." };
    },
    beginUpload() {
      const knowledgeSourceId = randomUUID();
      return {
        knowledgeSourceId,
        uploadUrl: sourceLink(origin, key, userId, knowledgeSourceId, "upload"),
      };
    },
    async readPages(id: string, startPage?: number, anchor?: PdfAnchor) {
      return pagesFrom(await read(id), startPage ?? anchor?.page ?? 1, anchor);
    },
    figureUrl(id: string, page: number, offset: number) {
      return sourceLink(origin, key, userId, id, "figure", undefined, { page, offset });
    },
    evidenceUrl(id: string, page?: number) {
      return sourceLink(origin, key, userId, id, "read") + (page ? "#page=" + page : "");
    },
    async validateRefs(refs: readonly Ref[]) {
      const sources = new Map<string, Awaited<ReturnType<typeof read>>>();
      for (const [refIndex, ref] of refs.entries()) {
        try {
          let source = sources.get(ref.knowledgeSourceId);
          if (!source) {
            source = await read(ref.knowledgeSourceId);
            sources.set(ref.knowledgeSourceId, source);
          }
          if (source.format === "text" && ref.anchor) throw Error("Text sources have no PDF anchors; cite a snippet instead.");
          const page = ref.anchor?.page;
          if (
            page !== undefined &&
            (!Number.isInteger(page) || page < 1 || page > source.pages.length)
          ) {
            throw Error(
              `Page ${page} is outside the source's ${source.pages.length} pages.`,
            );
          }
          if (ref.snippet !== undefined) {
            const snippet = normalizeQuote(ref.snippet);
            const candidates =
              page === undefined ? source.pages : [source.pages[page - 1]];
            if (
              !snippet ||
              !candidates.some((text) => normalizeQuote(text).includes(snippet))
            ) {
              throw Error(
                "The quoted snippet does not occur at the source reference.",
              );
            }
          }
        } catch (error) {
          throw Object.assign(
            error instanceof Error
              ? error
              : Error("Could not validate the reference."),
            { refIndex },
          );
        }
      }
      // Only valid inside this create_modules call, after every reference passed.
      return async (id: string, page?: number, anchor?: PdfAnchor) => {
        const source = sources.get(id);
        if (!source) throw Error("Source was not validated.");
        return pagesFrom(source, page ?? anchor?.page ?? 1, anchor);
      };
    },
  };
}

export type SourceAccess = ReturnType<typeof createSourceAccess>;

export function registerSourceTools(
  server: McpServer,
  access: SourceAccess,
  store: Store,
  uploadUri: string,
) {
  function result(data: Record<string, unknown>) {
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
      structuredContent: data,
    };
  }
  server.registerTool(
    "create_knowledge_source",
    {
      title: "Create a knowledge source",
      description: "Save agent-supplied plain text or Markdown as a private knowledge source. Content is preserved exactly; linked originals are not fetched or verified. Cite snippets without PDF anchors. Identical title and content retries return the same source.",
      annotations: { title: "Create a knowledge source", openWorldHint: false, readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      _meta: { ui: { visibility: ["model"] } },
      inputSchema: { title: z.string().min(1).max(160), content: z.string().min(1).max(256 * 1024) },
    },
    async ({ title, content }) => result(await access.createText(title, content)),
  );
  if (process.env.DATABASE_URL) {
    server.registerTool(
      "search_knowledge",
      {
        title: "Search knowledge",
        annotations: { openWorldHint: false, title: "Search knowledge", readOnlyHint: true },
        description:
          "Searches saved notes and messages, PDF titles, passages and active modules by keyword. Results include page links for matching passages and IDs for matching modules. Search an owned visualizer ID to read its exact saved HTML.",
        inputSchema: { query: z.string().trim().min(1).max(300) },
      },
      async ({ query }) =>
        result(await access.search(query, (await store.load()).session.modules)),
    );
  }
  registerAppTool(
    server,
    "upload_knowledge_source",
    {
      title: "Upload a knowledge source",
      annotations: { openWorldHint: false, title: "Upload a knowledge source", readOnlyHint: false, destructiveHint: true },
      description:
        "Opens a PDF upload app, with a private browser upload link as fallback.",
      inputSchema: {},
      _meta: { ui: { resourceUri: uploadUri } },
    },
    async () => result(access.beginUpload()),
  );
  server.registerTool(
    "read_knowledge_source",
    {
      title: "Read a knowledge source",
      annotations: { openWorldHint: false, title: "Read a knowledge source", readOnlyHint: true },
      description:
        "Returns title and exact content for agent-supplied text, or text and physical page numbers from a saved PDF, starting at the requested page (default 1). For a chapter, use the inclusive physical PDF anchor and keep it on continuation calls. Teach directly from the returned pages. The result includes nextPage when more pages are available.",
      inputSchema: {
        knowledgeSourceId: z.uuid(),
        anchor: pdfAnchor.optional(),
        startPage: z.number().int().positive().optional(),
      },
    },
    async ({ knowledgeSourceId, startPage, anchor }) => {
      const source = await access.readPages(knowledgeSourceId, startPage, anchor);
      if ("figuresInRange" in source) {
        const { figuresInRange, layoutInRange, ...pages } = source;
        if (!anchor || (anchor.endPage ?? anchor.page) !== anchor.page) return result(pages);
        const figures = await figuresInRange(anchor.page, anchor.page);
        return { ...result(pages), _meta: { figures: figures.map(f => ({
          page: f.page, pageOffset: f.pageOffset, url: access.figureUrl(knowledgeSourceId, f.page, f.pageOffset),
        })) } };
      }
      return result({ title: source.title, content: source.content, provenance: source.provenance });
    },
  );
}
