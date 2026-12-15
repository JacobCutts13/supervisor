// Parse without a DOM. Only reconstructed elements and typed attribute values reach srcdoc.
import { SaxesParser } from "saxes";

const shapes = new Set([
  "svg",
  "g",
  "circle",
  "rect",
  "line",
  "text",
  "desc",
  "title",
]);
const numbers = new Set([
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "width",
  "height",
  "cx",
  "cy",
  "r",
  "rx",
  "stroke-width",
  "font-size",
]);
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function invalid(): never {
  throw Error(
    "Use a figure containing 1–24 SVG diagrams with simple shapes and numeric coordinates.",
  );
}

export const diagramHeightSource = "__supervisorDiagramHeight__";
export const diagramHeightMin = 48;
export const diagramHeightMax = 8192;

const limit = 32768;
function withinLimit(html: string) {
  return html.length <= limit && new TextEncoder().encode(html).length <= limit;
}

// One agent-authored document when html begins with <!doctype html>. Not parsed or rewritten.
export function visualizerDocument(html: string): string | undefined {
  if (!/^<!doctype\s+html>/i.test(html.trimStart())) return undefined;
  if (!withinLimit(html)) throw Error("Visualizer HTML must fit within 32 KiB.");
  return html;
}

export function visualizerSteps(html: string): string[] {
  if (!withinLimit(html)) invalid();
  const parser = new SaxesParser();
  const stack: string[] = [];
  const steps: string[] = [];
  let nodes = 0;
  parser.on("opentag", ({ name, attributes }) => {
    const parent = stack.at(-1);
    if (++nodes > 512 || stack.length >= 16) invalid();
    if (!parent && name !== "figure" && name !== "svg") invalid();
    if (parent === "figure" && name !== "svg") invalid();
    if (
      parent &&
      parent !== "figure" &&
      (!["svg", "g"].includes(parent) || !shapes.has(name) || name === "svg")
    )
      invalid();
    if (name === "svg") {
      if (steps.length >= 24) invalid();
      steps.push("");
    }
    stack.push(name);
    let tag = "<" + name;
    for (const [key, value] of Object.entries(attributes)) {
      if (name === "figure") invalid();
      if (
        key === "xmlns" &&
        name === "svg" &&
        value === "http://www.w3.org/2000/svg"
      )
        continue;
      if (
        name === "svg" &&
        ((key === "width" && value === "100%") ||
          (key === "role" && value === "img"))
      )
        continue;
      if (key === "class" && value === "c-blue") {
        tag += ' class="c-blue"';
        continue;
      }
      // A numeric dash and gap on a line, for reference marks in diagrams.
      if (name === "line" && key === "stroke-dasharray" && /^\d{1,5} \d{1,5}$/.test(value)) {
        tag += ' stroke-dasharray="' + value + '"';
        continue;
      }
      const valid = numbers.has(key)
        ? /^-?\d{1,5}(\.\d{1,4})?$/.test(value)
        : key === "viewBox" && name === "svg"
          ? /^-?\d{1,5} -?\d{1,5} [1-9]\d{0,4} [1-9]\d{0,4}$/.test(value)
          : ["fill", "stroke"].includes(key) &&
            /^(none|currentColor|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})$/.test(value);
      if (!valid) invalid();
      tag += " " + key + '="' + value + '"';
    }
    if (name !== "figure") steps[steps.length - 1] += tag + ">";
  });
  parser.on("text", (value) => {
    if (["text", "title", "desc"].includes(stack.at(-1) ?? ""))
      steps[steps.length - 1] += escape(value);
    else if (value.trim()) invalid();
  });
  parser.on("closetag", ({ name }) => {
    stack.pop();
    if (name !== "figure") steps[steps.length - 1] += "</" + name + ">";
  });
  parser.on("doctype", invalid);
  parser.on("processinginstruction", invalid);
  parser.on("cdata", invalid);
  parser.write(html).close();
  if (!steps.length) invalid();
  return steps;
}
