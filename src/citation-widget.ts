import { actionButton } from "./ui";
import type { App } from "@modelcontextprotocol/ext-apps";
export type SourcePreview = { title: string; page?: number; excerpt: string };

// A sibling of the note-bound passage: neither controls nor evidence enter offsets.
export function citations(app: App, refs: readonly { anchor?: { page: number } }[], previews?: (SourcePreview | null)[], urls?: (string | null)[]) {
  const group = document.createElement("span");
  group.className = "citations";
  let persistent: HTMLElement | undefined;
  refs.forEach((ref, index) => {
    const item = document.createElement("span");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "citation-marker";
    trigger.setAttribute("aria-label", `Source ${index + 1}`);
    trigger.dataset.number = String(index + 1);
    const panel = document.createElement("span");
    panel.className = "citation-preview";
    panel.popover = "auto";
    panel.id = "citation-" + crypto.randomUUID();
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", `Source ${index + 1}`);
    trigger.setAttribute("aria-controls", panel.id);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    const title = document.createElement("strong");
    const preview = previews?.[index];
    title.textContent = preview?.title ?? "Source unavailable";
    const page = document.createElement("p");
    page.textContent = preview && preview.page === undefined ? "Agent-supplied text" : `Page ${preview?.page ?? ref.anchor?.page ?? 1}`;
    const excerpt = document.createElement("blockquote");
    excerpt.textContent = preview?.excerpt || "Exact excerpt unavailable.";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const open = actionButton("Open original", "↗");
    const url = urls?.[index];
    open.disabled = !url || !preview;
    open.onclick = async () => {
      if (!url) return;
      try {
        const result = await app.openLink({ url });
        if (result.isError) throw Error();
      } catch { status.textContent = "Could not open source. Reopen the module to refresh its link."; }
    };
    const close = actionButton("Close", "×");
    panel.append(title, page, excerpt, open, close, status);
    function position() {
      if (!panel.isConnected) {
        observer.disconnect();
        document.removeEventListener("scroll", position, true);
        window.removeEventListener("resize", position);
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const below = innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const useBelow = below >= Math.min(240, above);
      panel.style.maxHeight = Math.min(360, Math.max(80, useBelow ? below : above)) + "px";
      const box = panel.getBoundingClientRect();
      panel.style.left = Math.max(12, Math.min(rect.left, innerWidth - box.width - 12)) + "px";
      panel.style.top = Math.max(12, useBelow ? rect.bottom : rect.top - box.height) + "px";
    }
    const observer = new ResizeObserver(position);
    const dismiss = () => {
      panel.hidePopover();
      trigger.focus({ preventScroll: true });
    };
    close.onclick = dismiss;
    trigger.onclick = () => {
      if (panel.matches(":popover-open")) { dismiss(); return; }
      persistent?.hidePopover();
      persistent = panel;
      panel.showPopover({ source: trigger });
      position();
      observer.observe(document.documentElement);
      observer.observe(panel);
      document.addEventListener("scroll", position, true);
      window.addEventListener("resize", position);
      (open.disabled ? close : open).focus({ preventScroll: true });
    };
    panel.addEventListener("beforetoggle", event => {
      const opened = (event as ToggleEvent).newState === "open";
      trigger.setAttribute("aria-expanded", String(opened));
      if (!opened) {
        observer.disconnect();
        document.removeEventListener("scroll", position, true);
        window.removeEventListener("resize", position);
        if (persistent === panel) persistent = undefined;
      }
    });
    item.onkeydown = event => {
      if (event.key === "Escape" && panel.matches(":popover-open")) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }
    };
    item.append(trigger, panel);
    group.append(item);
  });
  return group;
}
