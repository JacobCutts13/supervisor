import { pageLayout, type PdfBlock } from "./pdf-layout.js";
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
async function openPdf(bytes: Uint8Array) {
  const { getDocument, GlobalWorkerOptions } =
    await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Resolve the worker explicitly so serverless dependency tracing includes it.
  GlobalWorkerOptions.workerSrc = pathToFileURL(
    require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
  ).href;
  return getDocument({
    data: Uint8Array.from(bytes),
    useWorkerFetch: false,
    useSystemFonts: false,
    useWasm: false,
    verbosity: 0,
  });
}

type PdfItem = import("pdfjs-dist/types/src/display/api").TextItem;
function captions(items: PdfItem[]) {
  const figures = [];
  let lineStart = true;
  let length = 0;
  for (const item of items) {
    const text = normalizeQuote(item.str);
    if (text) {
      if (length) length++;
      const label = lineStart && /^(?:figure|fig\.)\s+\d+(?:[.–-]\d+)*[a-z]?(?=[.:\s]|$)/i.exec(text);
      if (label) figures.push({ offset: length, label: label[0], item });
      length += text.length;
      lineStart = false;
    }
    if (item.hasEOL) lineStart = true;
  }
  return figures;
}

export async function extractPdf(bytes: Uint8Array) {
  const task = await openPdf(bytes);
  try {
    const doc = await task.promise;
    if (doc.numPages > 800)
      throw Error("Choose a PDF of 800 pages or fewer.");
    let characters = 0;
    const pages: string[] = [];
    const layouts: PdfBlock[][] = [];
    const figures: { page: number; offset: number; label: string }[] = [];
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
      for (const { offset, label } of captions(content.items.filter((item): item is PdfItem => "str" in item))) figures.push({ page, offset, label });
      layouts.push(pageLayout(content, text));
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
    return { pages, layouts, figures, outline: outlineRanges };
  } finally {
    await task.destroy();
  }
}

export async function extractPages(bytes: Uint8Array) {
  return (await extractPdf(bytes)).pages;
}

// Inspect only the requested range. Avoid rasterizing pages whose drawing list
// consists entirely of text and clipping. A small probe distinguishes artwork
// from pale paragraph backgrounds, page rules and text glyphs.
export async function artworkPages(bytes: Uint8Array, first: number, last: number, captioned: Set<number>) {
  const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bitmap = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObjectRepeat, OPS.paintImageMaskXObjectGroup]);
  const task = await openPdf(bytes);
  try {
    const doc = await task.promise;
    const found: number[] = [];
    for (let n = first; n <= last; n++) {
      if (captioned.has(n)) continue;
      const page = await doc.getPage(n);
      try {
        const ops = await page.getOperatorList();
        if (ops.fnArray.some(op => bitmap.has(op))) { found.push(n); continue; }
        if (!ops.fnArray.some((op, i) => op === OPS.shadingFill || (op === OPS.constructPath && ops.argsArray[i][0] !== OPS.endPath))) continue;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 192 / Math.max(base.width, base.height) });
        const { createCanvas } = await import("@napi-rs/canvas");
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "white";
        const content = await page.getTextContent();
        for (const item of content.items) {
          if (!("str" in item) || !item.str.trim()) continue;
          const [a,b,,,x,y] = item.transform;
          const angle = Math.atan2(b,a);
          const start = viewport.convertToViewportPoint(x,y);
          ctx.save();
          ctx.translate(start[0], start[1]);
          ctx.rotate(viewport.rotation * Math.PI / 180 - angle);
          const h = item.height * viewport.scale;
          ctx.fillRect(-1, -1.2*h-1, item.width*viewport.scale+2, 1.6*h+2);
          ctx.restore();
        }
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let rows = 0;
        const columns = new Set<number>();
        for (let y = 0; y < canvas.height; y++) {
          let ink = false;
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            if (Math.min(data[i], data[i + 1], data[i + 2]) < 255) { columns.add(x); ink = true; }
          }
          if (ink) rows++;
        }
        if (rows >= 4 && columns.size >= 4) found.push(n);
      } finally { page.cleanup(); }
    }
    return found;
  } finally { await task.destroy(); }
}

// Render the composed page so PDF text, paths and image layers stay together.
export async function renderFigure(bytes: Uint8Array, physicalPage: number, offset: number) {
  const task = await openPdf(bytes);
  try {
    const page = await (await task.promise).getPage(physicalPage);
    const items = (await page.getTextContent()).items.filter((item): item is PdfItem => "str" in item);
    const caption = captions(items).find(figure => figure.offset === offset);
    if (!caption && offset !== -1) throw Error("Missing caption");
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1800 / Math.max(original.width, original.height) });
    const { createCanvas } = await import("@napi-rs/canvas");
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport, recordImages: true }).promise;
    // Only crop a single, upright bitmap immediately above its caption. Keep
    // full page width for overlaid labels and paths, and fall back on ambiguity.
    const coords: ArrayLike<number> | null = page.imageCoordinates;
    if (caption && coords?.length === 6 && !viewport.rotation && coords[0] === coords[2] && coords[1] === coords[5]) {
      const captionTop = viewport.convertToViewportPoint(caption.item.transform[4], caption.item.transform[5])[1] - caption.item.height * viewport.scale;
      const imageTop = coords[1] * canvas.height;
      const imageBottom = coords[3] * canvas.height;
      const preceding = items.slice(0, items.indexOf(caption.item)).filter(item => item.str.trim());
      const prior = preceding.at(-1);
      const upper = prior ? viewport.convertToViewportPoint(prior.transform[4], prior.transform[5])[1] + prior.height * viewport.scale * 0.4 : 0;
      if (imageBottom > imageTop && imageTop >= upper && imageBottom <= captionTop + 2 &&
          captionTop - imageBottom < canvas.height * 0.07 && (!prior || /[.!?]$/.test(prior.str.trim()))) {
        const top = Math.max(0, Math.floor(upper));
        const height = Math.ceil(captionTop) - top;
        if (height > 0 && top + height <= canvas.height) {
          const crop = createCanvas(canvas.width, height);
          crop.getContext("2d").drawImage(canvas, 0, top, canvas.width, height, 0, 0, canvas.width, height);
          return crop.toBuffer("image/png");
        }
      }
    }
    return canvas.toBuffer("image/png");
  } finally {
    await task.destroy();
  }
}
