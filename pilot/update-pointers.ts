import { actionButton } from "./ui";
import { captureNoteEditor } from "./note-widget";
import type { Note } from "./notes";
import type { PresentedModule } from "./modules";

type Destination = { element: HTMLElement; id: string; moduleId: string; noteId?: string; closed?: boolean };

export function updatePointers(root: HTMLElement, state: () => { modules: PresentedModule[]; notes: Note[] }, acknowledge: (destination: Destination) => Promise<void>) {
  const controls = document.createElement("nav");
  controls.className = "update-pointers";
  controls.setAttribute("aria-label", "Study updates");
  // Implicit-root intersections include ancestor iframe clipping, even when the
  // host origin prevents access to its scroll position or viewport.
  const viewport = document.createElement("div");
  viewport.setAttribute("aria-hidden", "true");
  viewport.className = "update-viewport";
  root.after(viewport, controls);
  let bounds: DOMRectReadOnly | undefined;
  let sample: ReturnType<typeof setTimeout> | undefined;
  const viewportObserver: IntersectionObserver | undefined = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => {
    bounds = entry.intersectionRect;
    synchronize();
    clearTimeout(sample);
    // An enclosing scroller can move the visible slice without changing its ratio.
    if (entry.isIntersecting && entry.intersectionRatio < 1 && !document.hidden) {
      sample = setTimeout(() => {
        viewportObserver?.unobserve(viewport);
        viewportObserver?.observe(viewport);
      }, 250);
    }
  }, { threshold: [0, 1] });
  viewportObserver?.observe(viewport);
  function button(label: string, icon: string, action: () => void) {
    const button = actionButton(label, icon);
    button.hidden = true;
    button.onclick = action;
    controls.append(button);
    return button;
  }
  const seen = new Set<string>();
  const saving = new Set<string>();
  let destinations: Destination[] = [];
  let above: Destination[] = [], below: Destination[] = [];
  let restore: (() => void) | undefined;
  let lastFocused: HTMLElement | undefined;
  root.addEventListener("focusin", event => {
    if (event.target instanceof HTMLElement) lastFocused = event.target;
  });
  function jump(destination: Destination | undefined) {
    if (!destination) return;
    if (!restore) {
      const origin = lastFocused;
      const editor = root.querySelector<HTMLElement>(".note-editor:not([hidden])");
      const card = origin?.closest<HTMLElement>("[data-module-id]") ?? [...root.querySelectorAll<HTMLElement>("[data-module-id]")].find(el => el.getBoundingClientRect().bottom > 0);
      const position = [scrollX, scrollY];
      const selection = origin instanceof HTMLTextAreaElement ? [origin.selectionStart, origin.selectionEnd] : undefined;
      const reopen = editor && captureNoteEditor(editor);
      const noteId = editor?.dataset.noteId;
      restore = () => {
        const open = root.querySelector<HTMLElement>(".note-editor:not([hidden])");
        if (open && open !== editor) open.hidden = true;
        if (editor && (!editor.isConnected || editor.hidden || editor.dataset.noteId !== noteId)) reopen?.();
        const focus = origin?.isConnected ? origin : (editor ? root.querySelector<HTMLTextAreaElement>(".note-editor:not([hidden]) textarea") : null) ?? (origin?.id ? document.getElementById(origin.id) : null) ?? root.querySelector<HTMLElement>('[data-module-id="' + CSS.escape(card?.dataset.moduleId ?? "") + '"]');
        focus?.focus({ preventScroll: true });
        if (selection && focus instanceof HTMLTextAreaElement) focus.setSelectionRange(selection[0], selection[1]);
        window.scrollTo({ left: position[0], top: position[1], behavior: "instant" });
      };
    }
    const top = bounds?.top ?? 0;
    const bottom = bounds?.bottom ?? innerHeight;
    const rect = destination.element.getBoundingClientRect();
    window.scrollBy({ top: rect.top + Math.min(rect.height, bottom - top) / 2 - (top + bottom) / 2, behavior: "instant" });
    if (destination.closed) destination.element.dispatchEvent(new CustomEvent("open-reply", { detail: destination.noteId }));
    if (!destination.noteId) root.querySelector<HTMLElement>(".note-editor:not([hidden])")?.setAttribute("hidden", "");
    const target = destination.noteId ? reply(destination.id, destination.noteId) : destination.element;
    const history = target?.closest<HTMLElement>(".note-history");
    if (target && history) {
      const rect = target.getBoundingClientRect();
      const frame = history.getBoundingClientRect();
      if (rect.top < frame.top || rect.bottom > frame.bottom) history.scrollTop += rect.top - frame.top;
    }
    if (target) {
      const rect = target.getBoundingClientRect();
      if (rect.top < top || rect.top >= bottom) window.scrollBy({ top: rect.top - top, behavior: "instant" });
    }
    (target?.closest<HTMLElement>("p") ?? target)?.focus({ preventScroll: true });
    synchronize();
  }
  const up = button("Updates above", "↑", () => jump(above[0]));
  const back = button("Return", "↶", () => { restore?.(); restore = undefined; synchronize(); });
  const down = button("Updates below", "→", () => jump(below[0]));
  function reply(id: string, noteId: string) {
    return root.querySelector<HTMLElement>('.note-editor:not([hidden])[data-note-id="' + CSS.escape(noteId) + '"] [data-message-id="' + CSS.escape(id) + '"] [data-reply-opening]');
  }
  const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  const observed = new Set<HTMLElement>();
  const visible = new Set<HTMLElement>();
  async function mark(element: HTMLElement) {
    const destination = destinations.find(d => d.element === element && !d.closed);
    const key = destination && JSON.stringify([destination.moduleId, destination.noteId, destination.id]);
    if (!destination || !key || document.hidden || (element.checkVisibility && !element.checkVisibility({ visibilityProperty:true, opacityProperty:true })) || !element.isConnected || !visible.has(element) || saving.has(key) || seen.has(key)) return;
    saving.add(key);
    try { await acknowledge(destination); seen.add(key); }
    catch { /* Retry when the learner next sees this update. */ }
    finally { saving.delete(key); synchronize(); }
  }
  function cancel(element: HTMLElement) {
    clearTimeout(timers.get(element));
    timers.delete(element);
    visible.delete(element);
  }
  const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(entries => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      cancel(el);
      if (!document.hidden && entry.intersectionRatio >= 0.99 && observed.has(el)) {
        visible.add(el);
        timers.set(el, setTimeout(() => void mark(el), 1000));
      }
    }
  }, { threshold: [0, .99, 1] });
  document.addEventListener("visibilitychange", () => {
    for (const el of observed) { cancel(el); observer?.unobserve(el); observer?.observe(el); }
  });
  function synchronize() {
    const { modules, notes } = state();
    destinations = [];
    for (const module of modules) {
      if (module.type !== "freeText") continue;
      for (const attempt of module.attempts) {
        if (!attempt.assessment || attempt.assessmentSeen || seen.has(JSON.stringify([module.id, undefined, attempt.id]))) continue;
        const element = root.querySelector<HTMLElement>('[data-assessment-id="' + CSS.escape(attempt.id) + '"]');
        if (element) destinations.push({ element, moduleId: module.id, id: attempt.id });
      }
    }
    for (const note of notes) {
      if (!note.unread) continue;
      for (const message of note.messages) {
        if (message.author !== "agent" || message.seen || seen.has(JSON.stringify([note.moduleId, note.id, message.id]))) continue;
        const body = reply(message.id, note.id);
        const element = body ?? root.querySelector<HTMLElement>('[data-note-ids~="' + CSS.escape(note.id) + '"]');
        if (element) destinations.push({ element, id: message.id, noteId: note.id, moduleId: note.moduleId, closed: !body });
      }
    }
    const targets = new Set(destinations.filter(d => !d.closed).map(d => d.element));
    for (const el of observed) if (!targets.has(el)) { cancel(el); observer?.unobserve(el); observed.delete(el); }
    for (const el of targets) if (!observed.has(el)) { observed.add(el); observer?.observe(el); }
    above = []; below = [];
    const top = bounds?.top ?? 0;
    const bottom = bounds?.bottom ?? innerHeight;
    controls.hidden = Boolean(bounds && (!bounds.width || !bounds.height));
    if (root.querySelector(".note-editor:not([hidden])")) {
      controls.style.top = top + 2 + "px";
      controls.style.bottom = "auto";
    } else {
      controls.style.top = "auto";
      controls.style.bottom = Math.max(0, innerHeight - bottom) + 8 + "px";
    }
    for (const d of destinations) {
      const rect = d.element.getBoundingClientRect();
      const history = d.element.closest(".note-history")?.getBoundingClientRect();
      if (rect.bottom <= Math.max(top, history?.top ?? top)) above.push(d);
      else if (rect.top >= Math.min(bottom, history?.bottom ?? bottom)) below.push(d);
    }
    above.sort((a,b) => b.element.getBoundingClientRect().bottom - a.element.getBoundingClientRect().bottom);
    below.sort((a,b) => a.element.getBoundingClientRect().top - b.element.getBoundingClientRect().top);
    for (const [button, group, direction] of [[up, above, "above"], [down, below, "below"]] as const) {
      button.hidden = !group.length;
      const label = group.length + (group.length === 1 ? " update " : " updates ") + direction;
      button.setAttribute("aria-label", label);
      button.querySelector(".ui-label")!.textContent = label;
    }
    back.hidden = !restore;
  }
  new MutationObserver(synchronize).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("scroll", synchronize, { capture: true, passive: true });
  window.addEventListener("resize", synchronize);
  return function focusAssessment(heading: HTMLElement) {
    const top = bounds?.top ?? 0;
    const bottom = bounds?.bottom ?? innerHeight;
    if (bottom <= top) return;
    heading.focus({ preventScroll: true });
    const rect = heading.getBoundingClientRect();
    const paragraph = heading.nextElementSibling;
    let end = rect.bottom;
    if (paragraph) {
      const body = paragraph.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(paragraph).lineHeight) || rect.height;
      end = Math.min(body.bottom, body.top + 2 * lineHeight);
    }
    if (rect.top < top || end > bottom) {
      const delta = rect.top < top ? rect.top - top : Math.min(rect.top - top, end - bottom);
      window.scrollBy({ top: delta, behavior: "instant" });
    }
  };
}
