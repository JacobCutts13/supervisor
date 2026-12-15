// Original, simple vector geometry. No private support-app icon assets are bundled.
const paths: Record<string, string> = {
  '✓': 'm3 8 3 3 7-7',
  '×': 'm4 4 8 8m0-8-8 8',
  '→': 'M2 8h12m-5-5 5 5-5 5',
  '↑': 'M8 14V2M3 7l5-5 5 5',
  '↗': 'M4 12 12 4M4 4h8v8',
  '↻': 'M13 6a5 5 0 1 0 0 5M13 2v4H9',
  '↶': 'M3 6h6a4 4 0 0 1 0 8M6 3 3 6l3 3',
  '✎': 'm3 10 7-7 3 3-7 7H3v-3Z',
};
export function actionButton(label: string, icon: string, shortcut?: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ui-button';
  const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  glyph.classList.add('ui-icon');
  glyph.setAttribute('viewBox', '0 0 16 16');
  glyph.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[icon] ?? paths['→']!);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  glyph.append(path);
  button.setAttribute('aria-label', label);
  const caption = document.createElement('span');
  caption.className = 'ui-label';
  caption.textContent = label.replace(/ →$/, '');
  const content = document.createElement("span");
  content.className = "ui-button-content";
  content.append(glyph, caption);
  button.append(content);
  if (shortcut) {
    const keys = document.createElement("span");
    keys.className = "ui-shortcut";
    for (const label of shortcut.split(" ")) {
      const key = document.createElement("kbd");
      key.textContent = label;
      keys.append(key);
    }
    button.append(keys);
  }
  return button;
}

export function setButtonLoading(button: HTMLButtonElement, loading: boolean) {
  button.disabled = loading;
  button.setAttribute("aria-busy", String(loading));
}
