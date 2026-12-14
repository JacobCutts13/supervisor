import { visualizerDocument, visualizerSteps } from "./visualizer.js";

const diagramFont = "16px system-ui";
const documentCsp =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'none'; base-uri 'none'; form-action 'none'";

function escapeSrcdoc(html: string) {
  return html.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function trustedDocumentFrame(html: string) {
  return (
    `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="${documentCsp}"><style>html,body{margin:0;padding:0;height:100%;overflow:hidden}</style>` +
    `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escapeSrcdoc(html)}" style="display:block;border:0;width:100vw;height:100vh"></iframe>`
  );
}

// The scriptless frame has an opaque origin. Measure the validated step using
// its own font in an isolated layout tree before passing it to the frame.
function fitLabels(step: string) {
  if (!step.includes("viewBox=") || !step.includes("<text")) return step;
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;visibility:hidden;pointer-events:none";
  host.setAttribute("aria-hidden", "true");
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = step;
  const svg = shadow.querySelector("svg")!;
  host.style.font = diagramFont;
  document.body.append(host);
  try {
    const { x, y, width, height } = svg.viewBox.baseVal;
    let left = x;
    let top = y;
    let right = x + width;
    let bottom = y + height;
    for (const label of svg.querySelectorAll("text")) {
      const box = label.getBBox();
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    const scale = Math.max((right - left) / width, (bottom - top) / height);
    // A distant label must not shrink an otherwise usable diagram to a speck.
    if (scale <= 1 || scale > 1.25) return step;
    // Glyph bounds can round differently at the final iframe scale.
    const fittedScale = Math.min(1.25, scale + 0.02);
    const fittedWidth = width * fittedScale;
    const fittedHeight = height * fittedScale;
    const bounds = [
      (left + right - fittedWidth) / 2,
      (top + bottom - fittedHeight) / 2,
      fittedWidth,
      fittedHeight,
    ];
    return step.replace(/viewBox="[^"]+"/, `viewBox="${bounds.join(" ")}"`);
  } finally {
    host.remove();
  }
}

export function visualizer(
  content: { html: string; title: string },
  step: number,
  select: (step: number) => void,
) {
  const container = document.createElement("div");
  container.className = "visualizer";
  const frame = document.createElement("iframe");
  frame.title = content.title;
  frame.referrerPolicy = "no-referrer";
  let standalone: string | undefined;
  try {
    standalone = visualizerDocument(content.html);
  } catch {
    standalone = undefined;
  }
  if (standalone) {
    frame.setAttribute("sandbox", "allow-scripts");
    frame.className = "standalone-document";
    frame.srcdoc = trustedDocumentFrame(standalone);
    container.dataset.standaloneDocument = "";
    container.append(frame);
    return container;
  }
  frame.tabIndex = -1;
  let steps: string[];
  try {
    steps = visualizerSteps(content.html);
  } catch {
    return container;
  }
  frame.setAttribute("sandbox", "");
  const show = (index: number) => {
    frame.srcdoc =
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>:root{color-scheme:light dark}body{margin:0;font:${diagramFont}}svg{display:block;width:100%;height:100vh}svg:where(:not([fill])){fill:currentColor}.c-blue{fill:#377ec0}@media(prefers-reduced-motion:no-preference){svg{animation:appear .18s ease-out}@keyframes appear{from{opacity:.5}}}</style>` +
      fitLabels(steps[index]);
  };
  show(step);
  container.append(frame);
  if (steps.length > 1) {
    const label = document.createElement("label");
    const caption = document.createElement("span");
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "1";
    slider.max = String(steps.length);
    slider.value = String(step + 1);
    const update = () => {
      caption.textContent = "Step " + slider.value + " of " + steps.length;
      slider.setAttribute("aria-valuetext", caption.textContent);
    };
    update();
    slider.oninput = () => {
      update();
      const index = slider.valueAsNumber - 1;
      select(index);
      show(index);
    };
    label.append(caption, slider);
    container.append(label);
  }
  return container;
}
