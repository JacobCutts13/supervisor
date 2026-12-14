import {
  diagramHeightMax,
  diagramHeightMin,
  diagramHeightSource,
  visualizerDocument,
  visualizerSteps,
} from "./visualizer.js";

const diagramFont = "16px system-ui";
const documentCsp =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'none'; base-uri 'none'; form-action 'none'";
function escapeSrcdoc(html: string) {
  return html.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function injectHeightReporter(html: string) {
  const reporter =
    `<script>(function(){var m=${JSON.stringify(diagramHeightSource)};function r(){var b=document.body,e=document.documentElement;if(b){b.style.height="auto";e.style.height="auto"}var h=Math.ceil(b?b.getBoundingClientRect().height:e.scrollHeight);parent.postMessage({source:m,height:h},"*")}new ResizeObserver(r).observe(document.documentElement);if(document.body)new ResizeObserver(r).observe(document.body);r()})()<\/script>`;
  const lower = html.toLowerCase();
  const end = lower.lastIndexOf("</body>");
  if (end !== -1) return html.slice(0, end) + reporter + html.slice(end);
  return html + reporter;
}

const diagramHeightShell =
  `<script>(function(){var m=${JSON.stringify(diagramHeightSource)},i=document.querySelector("iframe"),l=0,x=!1;function a(h){if(typeof h!=="number"||!Number.isFinite(h))return;h=Math.min(${diagramHeightMax},Math.max(${diagramHeightMin},Math.ceil(h)));if(Math.abs(h-l)<1&&!x)return;l=h;if(x){i.style.height="100%";parent.postMessage({source:m,height:window.innerHeight},"*");return}i.style.height=h+"px";parent.postMessage({source:m,height:h},"*")}window.addEventListener("message",function(e){if(e.source===parent&&e.data&&e.data.source===m&&"expanded"in e.data){x=!!e.data.expanded;a(l);return}if(e.source!==i.contentWindow||!e.data||e.data.source!==m||!("height" in e.data))return;a(e.data.height)});window.addEventListener("resize",function(){a(x?window.innerHeight:l)})})()<\/script>`;

function trustedDocumentFrame(html: string) {
  return (
    `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="${documentCsp}"><style>html,body{margin:0;padding:0;overflow:hidden}iframe{display:block;border:0;width:100%;overflow:hidden}</style>` +
    `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escapeSrcdoc(injectHeightReporter(html))}" style="display:block;border:0;width:100%;height:${diagramHeightMin}px"></iframe>` +
    diagramHeightShell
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
    frame.scrolling = "no";
    const onHeight = (event: MessageEvent) => {
      const shell = frame.contentWindow;
      if (event.source !== shell) return;
      const data = event.data;
      if (!data || data.source !== diagramHeightSource || typeof data.height !== "number") return;
      if (!Number.isFinite(data.height)) return;
      const height = Math.min(diagramHeightMax, Math.max(diagramHeightMin, Math.ceil(data.height)));
      if (container.classList.contains("expanded")) return;
      frame.style.height = `${height}px`;
    };
    window.addEventListener("message", onHeight);
    frame.srcdoc = trustedDocumentFrame(standalone);
    frame.addEventListener("load", () => {
      frame.contentWindow?.postMessage(
        { source: diagramHeightSource, expanded: container.classList.contains("expanded") },
        "*",
      );
    });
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
