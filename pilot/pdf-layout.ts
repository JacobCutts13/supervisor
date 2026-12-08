import type { TextContent, TextItem } from "pdfjs-dist/types/src/display/api";

export type PdfBlock = {
  start: number;
  end: number;
  kind: "p" | "h3" | "li" | "pre" | "row";
  indent: number;
  lineBreaks?: number;
  cells?: number[];
  spaces?: [number, number][];
};

export function pageLayout(content: TextContent, source: string): PdfBlock[] {
  const lines: {
    start: number;
    end: number;
    x: number;
    y: number;
    right: number;
    size: number;
    mono: boolean;
    spaces: [number, number][];
    cells: number[];
    columns: number[];
  }[] = [];
  let offset = 0;
  for (const item of content.items.filter((i): i is TextItem => "str" in i)) {
    const str = item.str.normalize("NFC").replace(/\s+/gu, " ").trim();
    if (!str) continue;
    const start = offset ? offset + 1 : 0;
    offset = start + str.length;
    if (!source.startsWith(str, start)) return [];
    const [, b, c, , x, y] = item.transform;
    if (b || c || item.dir !== "ltr") return [];
    const prior = lines.at(-1);
    const mono = content.styles[item.fontName]?.fontFamily === "monospace";
    const spaces: [number, number][] = [];
    if (mono) {
      const original = item.str.normalize("NFC").trim();
      let removed = 0;
      for (const run of original.matchAll(/ {2,}/g)) {
        spaces.push([start + run.index - removed, run[0].length - 1]);
        removed += run[0].length - 1;
      }
    }
    if (prior && Math.abs(prior.y - y) < item.height * 0.25) {
      if (x - prior.right > item.height * 1.8) {
        prior.cells.push(start);
        prior.columns.push(x);
      }
      if (mono && prior.mono) {
        const advance = item.width / Math.max(1, Array.from(item.str).length);
        const spacesBetween = Math.round((x - prior.right) / advance);
        if (Number.isFinite(spacesBetween) && spacesBetween > 1)
          prior.spaces.push([start - 1, Math.min(512, spacesBetween - 1)]);
      }
      prior.spaces.push(...spaces);
      prior.end = offset;
      prior.right = x + item.width;
      prior.mono &&= mono;
    } else {
      lines.push({
        start,
        end: offset,
        x: mono
          ? x + (item.str.match(/^ +/)?.[0].length ?? 0) * item.height * 0.6
          : x,
        y,
        right: x + item.width,
        size: item.height,
        mono,
        spaces,
        cells: [],
        columns: [x],
      });
    }
  }
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)];
  const left = Math.min(...lines.map((l) => l.x));
  const blocks: PdfBlock[] = [];
  let codeLineHeight = Infinity;
  let grid: number[] | undefined;
  for (const [i, line] of lines.entries()) {
    const before = lines[i - 1];
    const previous = blocks.at(-1);
    if (line.mono && !before?.mono) {
      codeLineHeight = Infinity;
      for (let j = i + 1; lines[j]?.mono; j++) {
        const spacing = lines[j - 1].y - lines[j].y;
        if (spacing > 0) codeLineHeight = Math.min(codeLineHeight, spacing);
      }
    }
    if (!line.mono && line.cells.length) {
      grid ??= line.columns;
      if (
        line.columns.length !== grid.length ||
        !grid.every((x, j) => Math.abs(x - line.columns[j]) < line.size) ||
        (!before?.cells.length && !lines[i + 1]?.cells.length)
      )
        return [];
    } else {
      grid = undefined;
    }
    const marker = /^([•▪◦‣]|[-*]|\d+[.)])\s/u.test(
      source.slice(line.start, line.end),
    );
    const gap = before ? before.y - line.y : Infinity;
    const separated = gap > line.size * 2 || gap < 0;
    let kind: PdfBlock["kind"] = line.mono
      ? "pre"
      : line.size > body * 1.18
        ? "h3"
        : marker
          ? "li"
          : line.cells.length
            ? "row"
            : "p";
    if (
      kind === "p" &&
      previous?.kind === "li" &&
      !separated &&
      line.x > left + line.size * 0.4
    )
      kind = "li";
    if (
      previous &&
      previous.kind === kind &&
      !marker &&
      !separated &&
      kind !== "pre" &&
      kind !== "row"
    )
      previous.end = line.end;
    else
      blocks.push({
        start: line.start,
        end: line.end,
        kind,
        indent: Math.max(0, Math.round((line.x - left) / (line.size * 0.6))),
        ...(line.mono &&
          before?.mono && {
            lineBreaks: Math.max(
              1,
              Math.min(32, Math.round(gap / codeLineHeight)),
            ),
          }),
        ...(line.spaces.length && { spaces: line.spaces }),
        ...(line.cells.length && { cells: line.cells }),
      });
  }
  return blocks;
}

export function renderPdf(
  root: HTMLElement,
  source: string,
  blocks: PdfBlock[],
) {
  const offsets = new WeakMap<Text, number>();
  root.replaceChildren();
  root.classList.add("markdown", "pdf-passage");
  function append(parent: HTMLElement, start: number, end: number) {
    const leaf = document.createTextNode(source.slice(start, end));
    offsets.set(leaf, start);
    parent.append(leaf);
  }
  let previous: HTMLElement | undefined;
  const lists: { indent: number; element: HTMLElement }[] = [];
  let table: HTMLElement | undefined;
  for (const block of blocks) {
    if (block.kind !== "li") lists.length = 0;
    if (block.kind !== "row") table = undefined;
    if (block.kind === "row") {
      if (!table) {
        table = document.createElement("table");
        root.append(table);
      }
      const row = document.createElement("tr");
      table.append(row);
      let start = block.start;
      for (const end of [...(block.cells ?? []), block.end]) {
        const cell = document.createElement("td");
        append(cell, start, end);
        row.append(cell);
        start = end;
      }
    } else if (block.kind === "pre") {
      const pre =
        previous?.tagName === "PRE" ? previous : document.createElement("pre");
      if (pre !== previous) root.append(pre);
      else pre.append("\n".repeat(block.lineBreaks ?? 1));
      pre.append(" ".repeat(Math.min(100, block.indent)));
      let start = block.start;
      for (const [at, extra] of block.spaces ?? []) {
        append(pre, start, at);
        pre.append(" ".repeat(extra));
        start = at;
      }
      append(pre, start, block.end);
      previous = pre;
      continue;
    } else {
      const el = document.createElement(
        block.kind === "h3" ? "h3" : block.kind === "li" ? "li" : "p",
      );
      if (block.kind === "li") {
        while (lists.length && lists.at(-1)!.indent > block.indent) lists.pop();
        const parent = lists.at(-1);
        if (!parent || parent.indent < block.indent) {
          const element = document.createElement(
            /^\d+[.)]/.test(source.slice(block.start, block.end)) ? "ol" : "ul",
          );
          (parent?.element.lastElementChild ?? root).append(element);
          lists.push({ indent: block.indent, element });
        }
        lists.at(-1)!.element.append(el);
      } else root.append(el);
      append(el, block.start, block.end);
    }
    previous = undefined;
  }
  return offsets;
}
