import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";

// Every displayed text run keeps its position in the original Markdown. Notes
// remain anchored to that source, never to a search for a repeated phrase.
export function markdown(root: HTMLElement, source: string, inline = false) {
  const offsets = new WeakMap<Text, number>();
  function text(parent: HTMLElement, start: number, end: number) {
    const leaf = document.createTextNode(source.slice(start, end));
    offsets.set(leaf, start);
    parent.append(leaf);
  }
  function render(node: Nodes, parent: HTMLElement) {
    const start = node.position?.start.offset ?? 0;
    const end = node.position?.end.offset ?? start;
    if (node.type === "root") {
      node.children.forEach((child) => render(child, parent));
      return;
    }
    if (node.type === "text" || node.type === "html") {
      text(parent, start, end);
      return;
    }
    let tag: keyof HTMLElementTagNameMap;
    switch (node.type) {
      case "paragraph":
        tag = inline ? "span" : "p";
        break;
      case "heading":
        tag = inline ? "strong" : (`h${Math.min(node.depth + 2, 6)}` as "h3");
        break;
      case "strong":
        tag = "strong";
        break;
      case "emphasis":
        tag = "em";
        break;
      case "list":
        tag = node.ordered ? "ol" : "ul";
        break;
      case "listItem":
        tag = "li";
        break;
      case "blockquote":
        tag = "blockquote";
        break;
      case "link":
        tag = "a";
        break;
      case "break":
        parent.append(document.createElement("br"));
        return;
      default:
        text(parent, start, end);
        return;
    }
    const element = document.createElement(tag);
    if (node.type === "paragraph" && inline) element.className = "markdown-paragraph";
    if (node.type === "link") {
      // No HTML parsing, images, event attributes, or executable URL schemes.
      try {
        const url = new URL(node.url);
        if (["https:", "http:"].includes(url.protocol)) {
          element.setAttribute("href", url.href);
          element.setAttribute("target", "_blank");
          element.setAttribute("rel", "noopener noreferrer");
        }
      } catch {
        /* Render the label without an unsafe destination. */
      }
    }
    if (node.type === "list" && node.ordered && node.start != null)
      element.setAttribute("start", String(node.start));
    parent.append(element);
    if ("children" in node)
      node.children.forEach((child) => render(child, element));
  }
  root.replaceChildren();
  root.classList.add("markdown");
  render(fromMarkdown(source), root);
  return offsets;
}
