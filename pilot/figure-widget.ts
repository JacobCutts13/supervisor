export type PdfFigure = { offset: number; label: string; url: string };

export function insertFigures(root: HTMLElement, positions: WeakMap<Text, number>, figures: PdfFigure[]) {
  const leaves = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let next = 0;
  while (next < figures.length && leaves.nextNode()) {
    let leaf = leaves.currentNode as Text;
    let start = positions.get(leaf);
    if (start === undefined) continue;
    while (next < figures.length && figures[next].offset < start + leaf.length) {
      const figure = figures[next++];
      if (figure.offset < start) continue;
      const caption = leaf.splitText(figure.offset - start);
      positions.set(caption, figure.offset);
      const control = document.createElement("button");
      control.className = "pdf-figure";
      control.type = "button";
      control.setAttribute("aria-label", "Enlarge " + figure.label);
      const image = document.createElement("img");
      image.loading = "lazy";
      image.alt = figure.label;
      image.src = figure.url;
      control.append(image);
      caption.before(control);
      control.onclick = () => {
        const dialog = document.createElement("dialog");
        dialog.className = "pdf-figure-dialog";
        dialog.setAttribute("aria-label", figure.label);
        const close = document.createElement("button");
        close.textContent = "Return to reading";
        close.onclick = () => dialog.close();
        const enlarged = image.cloneNode() as HTMLImageElement;
        enlarged.loading = "eager";
        dialog.append(close, enlarged);
        document.body.append(dialog);
        dialog.onclose = () => {
          dialog.remove();
          control.focus({ preventScroll: true });
        };
        dialog.showModal();
      };
      leaf = caption;
      start = figure.offset;
    }
    leaves.currentNode = leaf;
  }
}
