import { visualizerSteps } from "./visualizer.js";

export function visualizer(
  content: { html: string; title: string },
  step: number,
  select: (step: number) => void,
) {
  const container = document.createElement("div");
  container.className = "visualizer";
  let steps: string[];
  try {
    steps = visualizerSteps(content.html);
  } catch {
    return container;
  }
  const frame = document.createElement("iframe");
  frame.title = content.title;
  frame.setAttribute("sandbox", "");
  frame.referrerPolicy = "no-referrer";
  frame.tabIndex = -1;
  const show = (index: number) => {
    frame.srcdoc =
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>:root{color-scheme:light dark}body{margin:0;font:16px system-ui}svg{width:100%;height:100vh}svg:where(:not([fill])){fill:currentColor}.c-blue{fill:#377ec0}@media(prefers-reduced-motion:no-preference){svg{animation:appear .18s ease-out}@keyframes appear{from{opacity:.5}}}</style>` +
      steps[index];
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
