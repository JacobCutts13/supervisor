import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

export const maxPdfBytes = 16 * 1024 * 1024;

export function normalizeQuote(text: string) {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim();
}

/** Match normalized citations while retaining offsets into the original source. */
export function quoteOffset(text: string, quote: string): number {
  let normalized = "";
  const offsets: number[] = [];
  for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    for (const char of segment.normalize("NFC")) {
      if (/\s/u.test(char)) {
        if (!normalized || normalized.endsWith(" ")) continue;
        normalized += " ";
        offsets.push(index);
      } else {
        normalized += char;
        for (let unit = 0; unit < char.length; unit++) offsets.push(index);
      }
    }
  }
  const match = normalized.indexOf(normalizeQuote(quote));
  return match < 0 ? -1 : offsets[match] ?? -1;
}

/** Extract only in memory; keep the uploaded bytes as the authoritative source. */
export async function extractPdf(bytes: Uint8Array) {
  const { getDocument, GlobalWorkerOptions } =
    await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Resolve the worker explicitly so serverless dependency tracing includes it.
  GlobalWorkerOptions.workerSrc = pathToFileURL(
    require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
  ).href;
  const task = getDocument({
    data: Uint8Array.from(bytes),
    useWorkerFetch: false,
    useSystemFonts: false,
    useWasm: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 800)
      throw Error("Choose a PDF of 800 pages or fewer.");
    let characters = 0;
    const pages: string[] = [];
    for (let page = 1; page <= doc.numPages; page++) {
      const pdfPage = await doc.getPage(page);
      const content = await pdfPage.getTextContent();
      const text = normalizeQuote(
        content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      );
      if (text.length > 32000)
        throw Error(
          "This page has too much text. Split the PDF into smaller pages.",
        );
      characters += text.length;
      if (characters > 2_000_000) throw Error("This PDF exceeds two million extracted characters.");
      pages.push(text);
      pdfPage.cleanup();
    }
    if (!pages.some(Boolean))
      throw Error("This PDF has no readable text. Choose a text-based PDF.");
    const headings: { title: string; page: number; depth: number }[] = [];
    const outline = await doc.getOutline();
    const pending = (outline ?? []).slice(0, 800).reverse().map(entry => ({entry, depth: 0}));
    for (let visited = 0; pending.length && visited < 800; visited++) {
      const {entry, depth} = pending.pop()!;
      for (const child of entry.items.slice(0, 800 - visited - pending.length).reverse()) pending.push({entry: child, depth: depth + 1});
      try {
        const dest = typeof entry.dest === "string" ? await doc.getDestination(entry.dest) : entry.dest;
        if (!dest) continue;
        const page = 1 + (typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]));
        if (Number.isInteger(page) && page > 0 && page <= pages.length) headings.push({ title: entry.title.slice(0, 160), page, depth });
      } catch { /* Some outline entries link outside the PDF. */ }
    }
    if (!headings.length) pages.forEach((text, index) => {
      const heading = /^(Chapter \d+|Part [IVXLCDM]+)\b/i.exec(text);
      if (heading) headings.push({ title: text.slice(0, 100), page: index + 1, depth: 0 });
    });
    headings.sort((a, b) => a.page - b.page);
    const outlineRanges = headings.filter(h => h.depth === 0 || /^(?:chapter\s+)?\d+[.:\s]/i.test(h.title)).map(({title, page, depth}) => ({
      title, anchor: { type: "pdf" as const, page, endPage: (headings.find(h => h.page > page && h.depth <= depth)?.page ?? pages.length + 1) - 1 },
    }));
    return { pages, outline: outlineRanges };
  } finally {
    await task.destroy();
  }
}

export async function extractPages(bytes: Uint8Array) {
  return (await extractPdf(bytes)).pages;
}
