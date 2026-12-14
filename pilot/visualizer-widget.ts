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

type StandaloneShell = { frame: HTMLIFrameElement; container: HTMLElement };

const standaloneShells = new WeakMap<MessageEventSource, StandaloneShell>();
let diagramHeightListener: ((event: MessageEvent) => void) | undefined;

function standaloneByShell(source: MessageEventSource | null) {
  if (!source) return undefined;
  const cached = standaloneShells.get(source);
  if (cached?.frame.isConnected) return cached;
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe.standalone-document")) {
    if (frame.contentWindow !== source) continue;
    const container = frame.closest<HTMLElement>(".visualizer");
    if (!container) continue;
    const ctx = { frame, container };
    standaloneShells.set(source, ctx);
    return ctx;
  }
  return undefined;
}

function ensureDiagramHeightListener() {
  if (diagramHeightListener) return;
  diagramHeightListener = (event: MessageEvent) => {
    const ctx = standaloneByShell(event.source);
    if (!ctx) return;
    const data = event.data;
    if (!data || data.source !== diagramHeightSource || typeof data.height !== "number") return;
    if (!Number.isFinite(data.height)) return;
    const height = Math.min(diagramHeightMax, Math.max(diagramHeightMin, Math.ceil(data.height)));
    ctx.frame.dataset.diagramContentHeight = String(height);
    if (ctx.container.classList.contains("expanded")) return;
    ctx.frame.style.height = `${height}px`;
  };
  window.addEventListener("message", diagramHeightListener);
}

function escapeSrcdoc(html: string) {
  return html.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function diagramHeightReporterScript() {
  return `<script>
(function () {
  var marker = ${JSON.stringify(diagramHeightSource)};
  var html = document.documentElement;
  var body = document.body;

  function measure() {
    html.style.overflow = "hidden";
    html.style.minHeight = "0";
    html.style.height = "auto";
    if (!body) return Math.ceil(html.scrollHeight);
    body.style.overflow = "hidden";
    body.style.minHeight = "0";
    body.style.height = "auto";
    var style = getComputedStyle(body);
    var margins = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    var docScroll = html.scrollHeight;
    var bodyScroll = body.scrollHeight + margins;
    return Math.ceil(Math.max(docScroll, bodyScroll));
  }

  var posted = -1;
  var timer = 0;
  var lastWidth = window.innerWidth;
  var settling = 0;

  function publish(height) {
    if (posted < 0 && height <= ${diagramHeightMin + 1}) return;
    if (posted > ${diagramHeightMin + 32} && height <= ${diagramHeightMin + 1}) return;
    if (Math.abs(height - posted) < 1) {
      settleLayout();
      return;
    }
    posted = height;
    parent.postMessage({ source: marker, height: height }, "*");
    settleLayout();
  }

  function settleLayout() {
    clearTimeout(settling);
    settling = setTimeout(function () {
      settling = 0;
      var overflow = document.documentElement.scrollHeight - window.innerHeight;
      if (overflow <= 1) return;
      var next = measure();
      if (next > posted + 1) publish(next);
      else settleLayout();
    }, 32);
  }

  function reportSoon() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      timer = 0;
      publish(measure());
    }, 0);
  }

  function report() {
    if (Math.abs(window.innerWidth - lastWidth) > 1) {
      lastWidth = window.innerWidth;
      posted = -1;
    }
    reportSoon();
  }

  var observer = new ResizeObserver(function () {
    report();
  });
  observer.observe(html);
  if (body) observer.observe(body);
  window.addEventListener("message", function (event) {
    if (event.source !== parent || !event.data || event.data.source !== marker) return;
    if (event.data.request === "remeasure") {
      posted = -1;
      report();
    }
  });
  window.addEventListener("load", report);
  if (document.readyState === "complete") report();
  else report();
})();
<\/script>`;
}

function diagramHeightShellScript() {
  return `<script>
(function () {
  var marker = ${JSON.stringify(diagramHeightSource)};
  var inner = document.querySelector("iframe");
  if (!inner) return;
  var contentHeight = ${diagramHeightMin};
  var expanded = false;
  var reported = -1;
  var ready = false;

  function clamp(value) {
    return Math.min(${diagramHeightMax}, Math.max(${diagramHeightMin}, Math.ceil(value)));
  }

  function notifyParent(height, force) {
    if (!force && Math.abs(height - reported) < 1) return;
    reported = height;
    parent.postMessage({ source: marker, height: height }, "*");
  }

  function syncLayout(force) {
    if (!ready && !expanded) return;
    if (expanded) {
      inner.style.height = "100%";
      notifyParent(window.innerHeight, true);
      return;
    }
    var height = clamp(contentHeight);
    inner.style.height = height + "px";
    notifyParent(height, force);
  }

  window.addEventListener("message", function (event) {
    if (event.source === parent && event.data && event.data.source === marker && "expanded" in event.data) {
      expanded = !!event.data.expanded;
      syncLayout(true);
      return;
    }
    if (event.source !== inner.contentWindow || !event.data || event.data.source !== marker) return;
    if (typeof event.data.height !== "number" || !Number.isFinite(event.data.height)) return;
    var next = clamp(event.data.height);
    if (ready && contentHeight > ${diagramHeightMin + 32} && next <= ${diagramHeightMin + 1}) return;
    ready = true;
    contentHeight = next;
    syncLayout(false);
  });

  window.addEventListener("resize", function () {
    reported = -1;
    if (!expanded && inner.contentWindow) {
      inner.contentWindow.postMessage({ source: marker, request: "remeasure" }, "*");
    }
    syncLayout(true);
  });
})();
<\/script>`;
}

function injectHeightReporter(html: string) {
  const reporter = diagramHeightReporterScript();
  const lower = html.toLowerCase();
  const end = lower.lastIndexOf("</body>");
  if (end !== -1) return html.slice(0, end) + reporter + html.slice(end);
  return html + reporter;
}

function trustedDocumentFrame(html: string) {
  return (
    `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="${documentCsp}">` +
    `<style>html,body{margin:0;padding:0;overflow:hidden}iframe{display:block;border:0;width:100%;overflow:hidden}</style>` +
    `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escapeSrcdoc(injectHeightReporter(html))}" style="display:block;border:0;width:100%;height:${diagramHeightMin}px"></iframe>` +
    diagramHeightShellScript()
  );
}

export function notifyStandaloneDiagramExpanded(
  frame: HTMLIFrameElement,
  expanded: boolean,
) {
  const next = expanded ? "1" : "";
  if (expanded) {
    const measured = frame.dataset.diagramContentHeight ?? String(Math.round(frame.getBoundingClientRect().height));
    if (measured) frame.dataset.diagramInlineHeight = measured;
  }
  if (frame.dataset.diagramExpanded === next) return;
  frame.dataset.diagramExpanded = next;
  frame.contentWindow?.postMessage({ source: diagramHeightSource, expanded }, "*");
  if (expanded) frame.style.height = "";
  else {
    const inline = frame.dataset.diagramInlineHeight ?? frame.dataset.diagramContentHeight;
    if (inline) frame.style.height = `${inline}px`;
  }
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
    ensureDiagramHeightListener();
    frame.setAttribute("sandbox", "allow-scripts");
    frame.className = "standalone-document";
    frame.scrolling = "no";
    const registerShell = () => {
      const shell = frame.contentWindow;
      if (shell) standaloneShells.set(shell, { frame, container });
      notifyStandaloneDiagramExpanded(frame, container.classList.contains("expanded"));
    };
    frame.addEventListener("load", registerShell, { once: true });
    frame.srcdoc = trustedDocumentFrame(standalone);
    if (frame.contentDocument?.readyState === "complete") registerShell();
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