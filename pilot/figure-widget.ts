export type PdfFigure = { offset: number; page: number; pageOffset: number; label: string; url: string };
type Renew = (figure: PdfFigure) => Promise<string>;

function figureButton(figure: PdfFigure, renew: Renew) {
  const control = document.createElement("button");
  control.className = "pdf-figure";
  control.type = "button";
  const image = document.createElement("img");
  image.loading = "lazy";
  image.alt = figure.label;
  const label = () => control.setAttribute("aria-label", "Enlarge " + figure.label);
  let attempted = false;
  let renewing = false;
  async function retry() {
    if (renewing) return;
    attempted = true;
    renewing = true;
    try {
      figure.url = await renew(figure);
      image.src = figure.url;
    } catch {
      control.setAttribute("aria-label", "Retry loading " + figure.label);
      image.alt = "Retry loading " + figure.label;
    } finally { renewing = false; }
  }
  image.onerror = () => {
    if (!attempted) void retry();
    else {
      control.setAttribute("aria-label", "Retry loading " + figure.label);
      image.alt = "Retry loading " + figure.label;
    }
  };
  image.onload = () => { image.alt = figure.label; label(); };
  image.src = figure.url;
  control.append(image);
  label();
  control.onclick = () => {
    if (!image.naturalWidth) { void retry(); return; }
    const dialog = document.createElement("dialog");
    dialog.className = "pdf-figure-dialog";
    dialog.setAttribute("aria-label", figure.label);
    const close = document.createElement("button");
    close.textContent = "Return to reading";
    close.onclick = () => dialog.close();
    // Reuse the visible pixels even if the original signed request has expired.
    const enlarged = document.createElement("canvas");
    enlarged.width = image.naturalWidth;
    enlarged.height = image.naturalHeight;
    enlarged.getContext("2d")?.drawImage(image, 0, 0);
    enlarged.setAttribute("role", "img");
    enlarged.setAttribute("aria-label", figure.label);
    dialog.append(close, enlarged);
    document.body.append(dialog);
    dialog.onclose = () => { dialog.remove(); control.focus({ preventScroll: true }); };
    dialog.showModal();
  };
  return control;
}

export function insertFigures(root: HTMLElement, positions: WeakMap<Text, number>, figures: PdfFigure[], renew: Renew) {
  if (!figures.length) return;
  const leaves = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let next = 0;
  while (next < figures.length && leaves.nextNode()) {
    let leaf = leaves.currentNode as Text;
    let start = positions.get(leaf);
    if (start === undefined) continue;
    while (next < figures.length && figures[next].offset < start + leaf.length) {
      const figure = figures[next++];
      // Empty PDF pages and Markdown separators have no visible text node.
      const split = Math.max(start, figure.offset);
      const after = leaf.splitText(split - start);
      positions.set(after, split);
      after.before(figureButton(figure, renew));
      leaf = after;
      start = split;
    }
    leaves.currentNode = leaf;
  }
  for (; next < figures.length; next++) root.append(figureButton(figures[next], renew));
}
