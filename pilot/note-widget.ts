import { actionButton, setButtonLoading } from "./ui";
import type { Note, NoteMessage, Passage } from "./notes.js";

export type NoteChange = {
  noteId: string;
  passage?: Passage;
  message?: { id: string; body: string; previousBody?: string };
  observedReplyId?: string;
};

const restoreEditors = new WeakMap<HTMLElement, () => void>();
export function captureNoteEditor(editor: HTMLElement) {
  return restoreEditors.get(editor);
}
function setMessageBody(body: HTMLElement, text: string) {
  const opening = document.createElement("span");
  opening.dataset.replyOpening = "";
  opening.textContent = text.slice(0, 40);
  body.replaceChildren(opening, text.slice(40));
}
function appendMessage(history: HTMLElement, entry: NoteMessage) {
  const line = document.createElement("div");
  line.dataset.messageId = entry.id;
  const author = document.createElement("strong");
  author.textContent = entry.author === "agent" ? "Agent" : "You";
  const body = document.createElement("p");
  setMessageBody(body, entry.body);
  body.tabIndex = -1;
  line.append(author, body);
  history.append(line);
  return author;
}

const threadUpdates = new WeakMap<HTMLElement, (note: Note) => void>();

export function updateNoteThread(editor: HTMLElement, note: Note) {
  threadUpdates.get(editor)?.(note);
}

export function noteWidget(
  save: (change: NoteChange) => Promise<Note>,
  refresh: () => void,
  savedNote?: (id: string) => Note | undefined,
) {
  const drafts = new Map<string, string>();
  const ids = new Map<string, string>();
  let saving = false;
  let suppressPreview = false;
  let active: HTMLElement | undefined;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  function control(
    parent: HTMLElement,
    caption: string,
    icon: string,
    action: () => void,
    shortcut?: string,
  ) {
    const button = actionButton(caption, icon, shortcut);
    button.onclick = action;
    parent.append(button);
    return button;
  }

  function bind(
    el: HTMLElement,
    moduleId: string,
    field: Passage["field"],
    notes: Note[],
    source = el.textContent ?? "",
    positions?: WeakMap<Text, number>,
  ) {
    el.dataset.noteField = field;
    el.addEventListener("restore-editor", event => {
      const { anchor, note, edit } = (event as CustomEvent<{anchor:Passage; note?:Note; edit?:NoteMessage}>).detail;
      open(anchor, note, edit, true);
    });
    const value = source;
    const records = notes.filter(
      (n) => n.moduleId === moduleId && n.field === field,
    );
    const marks = new Map<HTMLElement, Note[]>();
    el.addEventListener("note-seen", updateUnread);
    function updateUnread() {
      const seen = new Set<string>();
      for (const [mark, covering] of marks) {
        const unread = covering.filter(n => (savedNote?.(n.id) ?? n).unread);
        const firstUnread = unread.some(n => !seen.has(n.id));
        covering.forEach(n => seen.add(n.id));
        mark.classList.toggle("unread", firstUnread);
        mark.setAttribute("aria-label", (unread.length ? "Unread reply. " : "") + "Notes on " + mark.textContent);
      }
    }
    const editor = document.createElement("aside");
    editor.className = "note-editor";
    editor.hidden = true;
    const preview = document.createElement("span");
    preview.className = "note-preview";
    preview.hidden = true;
    preview.setAttribute("role", "tooltip");
    // Written attempts are retained across card renders; keep their overlays with them.
    const panel = el.closest(".written-attempt") ?? el.closest("section");
    panel?.append(editor, preview);
    el.tabIndex = 0;
    let overlayRange: Range | undefined;
    function place(element: HTMLElement) {
      const rect = overlayRange?.getBoundingClientRect() ?? el.getBoundingClientRect();
      const viewport = window.visualViewport;
      const height = viewport?.height ?? innerHeight;
      const width = viewport?.width ?? innerWidth;
      const belowSpace = height - rect.bottom - 16;
      const aboveSpace = rect.top - 16;
      const belowPreferred = belowSpace >= Math.min(240, aboveSpace);
      element.style.maxHeight = Math.max(60, Math.min(360, belowPreferred ? belowSpace : aboveSpace)) + "px";
      element.style.left = Math.max(8, Math.min(rect.left, width - element.offsetWidth - 8)) + "px";
      const below = rect.bottom + 8;
      const preferredTop = belowPreferred ? below : rect.top - element.offsetHeight - 8;
      element.style.top = Math.max(8, Math.min(preferredTop, height - element.offsetHeight - 8)) + "px";
    }
    const reposition = () => {
      if (!editor.hidden) place(editor);
      if (!preview.hidden) place(preview);
    };
    // Bind listeners to the rendered field's lifetime, including full rerenders.
    const lifetime = new AbortController();
    const observer = new MutationObserver(() => {
      if (!el.isConnected) { lifetime.abort(); observer.disconnect(); }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("pointerdown", event => {
      if (editor.hidden || saving || !(event.target instanceof Node) || editor.contains(event.target)) return;
      if (editor.querySelector("textarea")?.value) return;
      editor.hidden = true;
      CSS.highlights?.delete("note-selection");
    }, { signal: lifetime.signal });
    window.addEventListener("resize", reposition, { signal: lifetime.signal });
    document.addEventListener("scroll", reposition, { capture: true, signal: lifetime.signal });
    window.visualViewport?.addEventListener("resize", reposition, { signal: lifetime.signal });
    function visibleQuote(anchor: Passage) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let text = "";
      let previousBlock: Element | null = null;
      while (walker.nextNode()) {
        const leaf = walker.currentNode as Text;
        const base = mapped.get(leaf);
        if (base === undefined) continue;
        const start = Math.max(anchor.start, base);
        const end = Math.min(anchor.end, base + leaf.length);
        if (end <= start) continue;
        const block = leaf.parentElement?.closest("p, .markdown-paragraph, h1, h2, h3, h4, h5, h6, li, pre, td, blockquote") ?? el;
        if (previousBlock && block !== previousBlock) text += " ";
        text += leaf.data.slice(start - base, end - base);
        previousBlock = block;
      }
      return text || anchor.quote;
    }
    let timer: ReturnType<typeof setTimeout>;
    function open(anchor: Passage, note?: Note, edit?: NoteMessage, navigate = false) {
      if (saving) return;
      if (note) note = savedNote?.(note.id) ?? note;
      const activeBox = active?.isConnected ? active.querySelector("textarea") : null;
      if (!navigate && activeBox?.value && !active?.hidden && !(edit && active === editor && editor.dataset.mode === "reply")) {
        activeBox.focus({ preventScroll: true });
        return;
      }
      preview.hidden = true;
      active?.setAttribute("hidden", "");
      active = editor;
      editor.replaceChildren();
      editor.hidden = false;
      const key = JSON.stringify([
        moduleId,
        field,
        anchor.start,
        anchor.end,
        edit?.id,
      ]);
      const id = note?.id ?? ids.get(key) ?? crypto.randomUUID();
      ids.set(key, id);
      restoreEditors.set(editor, () => {
        const field = document.querySelector<HTMLElement>('[data-module-id="' + CSS.escape(moduleId) + '"] [data-note-field="' + CSS.escape(anchor.field) + '"]');
        field?.dispatchEvent(new CustomEvent("restore-editor", { detail: { anchor, note, edit } }));
      });
      editor.dataset.noteId = id;
      editor.dataset.mode = edit ? "edit" : note ? "reply" : "create";
      const messageId =
        edit?.id ?? ids.get(key + ":message") ?? crypto.randomUUID();
      ids.set(key + ":message", messageId);
      const quote = document.createElement("blockquote");
      quote.textContent = visibleQuote(anchor);
      editor.append(quote);
      const history = document.createElement("div");
      history.className = "note-history";
      editor.append(history);
      let displayedNote = note;
      const rows = new Map<string, HTMLElement>();
      function addEntry(entry: NoteMessage) {
        const author = appendMessage(history, entry);
        rows.set(entry.id, author.nextElementSibling as HTMLElement);
        if (entry.author === "user") {
          const editButton = document.createElement("button");
          editButton.type = "button";
          editButton.className = "note-edit";
          editButton.title = "Edit note";
          editButton.setAttribute("aria-label", editButton.title);
          editButton.innerHTML = '<svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="m4 16-1 5 5-1L21 7l-4-4zM14 6l4 4"/></svg>';
          editButton.onclick = () => {
            const latest = displayedNote?.messages.find(message => message.id === entry.id);
            if (latest) open(anchor, displayedNote, latest);
          };
          author.append(editButton);
        }
      }
      for (const entry of note?.messages ?? []) addEntry(entry);
      threadUpdates.set(editor, latest => {
        displayedNote = latest;
        for (const entry of latest.messages) {
          const body = rows.get(entry.id);
          if (!body) addEntry(entry);
          else if (body.textContent !== entry.body) setMessageBody(body, entry.body);
        }
      });
      const box = document.createElement("textarea");
      box.setAttribute("aria-label", edit ? "Edit your note" : note ? "Reply to thread" : "Add a note");
      box.placeholder = edit ? "Edit your message…" : note ? "Reply to thread…" : "Add a note, or save just the highlight.";
      box.value = drafts.get(key) ?? edit?.body ?? "";
      box.oninput = () => { drafts.set(key, box.value); updateSubmit(); place(editor); };
      const composer = document.createElement("div");
      composer.className = "ui-composer";
      const toolbar = document.createElement("div");
      toolbar.className = "ui-toolbar";
      composer.append(box);
      editor.append(composer, toolbar);
      const status = document.createElement("span");
      status.setAttribute("role", "status");
      const submit = control(
        toolbar,
        edit ? "Save edit" : note ? "Reply" : "Save highlight",
        note && !edit ? "↑" : "✓",
        async () => {
          if (submit.disabled) return;
          saving = true;
          setButtonLoading(submit, true);
          box.readOnly = true;
          cancel.disabled = true;
          submit.disabled = true;
          try {
            const body = box.value.trim();
            if (edit && !body) throw Error("Enter text to edit this message.");
            await save({
              noteId: id,
              passage: {
                moduleId,
                field,
                start: anchor.start,
                end: anchor.end,
                quote: anchor.quote,
              },
              ...(body && {
                message: {
                  id: messageId,
                  body,
                  ...(edit && { previousBody: edit.body }),
                },
              }),
            });
            drafts.delete(key);
            ids.delete(key + ":message");
            CSS.highlights?.delete("note-selection");
            const returnFocus = document.hasFocus() && (editor.contains(document.activeElement) || document.activeElement === document.body);
            editor.hidden = true;
            refresh();
            const savedMark = document.querySelector<HTMLElement>('[data-note="' + id + '"]');
            if (returnFocus && savedMark) { suppressPreview = true; savedMark.focus({ preventScroll: true }); }
          } catch (error) {
            status.textContent =
              error instanceof Error
                ? error.message
                : "Could not save. Try again.";
            box.readOnly = false;
            cancel.disabled = false;
            submit.disabled = false;
          } finally {
            saving = false;
            setButtonLoading(submit, false);
          }
        },
        mac ? "⌘ ↵" : "Ctrl ↵",
      );
      function updateSubmit() {
        const hasText = Boolean(box.value.trim());
        submit.disabled = Boolean(note) && !hasText;
        if (!note) {
          const label = hasText ? "Save note" : "Save highlight";
          submit.setAttribute("aria-label", label);
          submit.querySelector(".ui-label")!.textContent = label;
        }
      }
      updateSubmit();
      submit.classList.add("primary");
      submit.setAttribute(
        "aria-keyshortcuts",
        mac ? "Meta+Enter" : "Control+Enter",
      );
      const cancel = control(
        toolbar,
        "Cancel",
        "×",
        () => {
          const draft = box.value;
          drafts.delete(key);
          if (edit && note) {
            editor.hidden = true;
            open(anchor, note);
            return;
          }
          CSS.highlights?.delete("note-selection");
          editor.replaceChildren(status);
          status.textContent = "Nothing saved";
          if (draft)
            control(editor, "Undo", "↶", () => {
              drafts.set(key, draft);
              open(anchor, note, edit);
            });
          if (!draft) editor.hidden = true;
          el.focus({ preventScroll: true });
        },
        "Esc",
      );
      cancel.setAttribute("aria-keyshortcuts", "Escape");
      toolbar.append(cancel, submit);
      editor.append(status);
      editor.onkeydown = (e) => {
        if (e.key === "Escape" && !e.isComposing && !e.repeat) {
          e.preventDefault(); e.stopPropagation(); cancel.click();
        }
      };
      box.onkeydown = (e) => {
        if (e.isComposing || e.repeat) return;

        if (
          e.key === "Enter" &&
          (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)
        ) {
          e.preventDefault();
          submit.click();
        }
      };
      box.oncopy = (e) => {
        if (!box.value && e.clipboardData) {
          e.clipboardData.setData("text/plain", visibleQuote(anchor));
          e.preventDefault();
        }
      };
      place(editor);
      history.scrollTop = history.scrollHeight;
      box.focus({ preventScroll: true });

    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const leaves: Text[] = [];
    while (walker.nextNode()) leaves.push(walker.currentNode as Text);
    const mapped = new WeakMap<Text, number>();
    let plainOffset = 0;
    for (const leaf of leaves) {
      const base = positions ? positions.get(leaf) : plainOffset;
      if (base === undefined) continue;
      plainOffset += leaf.length;
      const limit = base + leaf.length;
      const offsets = [
        ...new Set([
          base,
          limit,
          ...records
            .flatMap((n) => [n.start, n.end])
            .filter((n) => n > base && n < limit),
        ]),
      ].sort((a, b) => a - b);
      const fragment = document.createDocumentFragment();
      for (let i = 1; i < offsets.length; i++) {
        const start = offsets[i - 1],
          end = offsets[i];
        const covering = records.filter(
          (n) => n.start <= start && n.end >= end,
        );
        const chunk = document.createTextNode(value.slice(start, end));
        mapped.set(chunk, start);
        if (!covering.length) {
          fragment.append(chunk);
          continue;
        }
        const mark = document.createElement("mark");
        mark.append(chunk);
        mark.tabIndex = 0;
        mark.setAttribute("role", "button");
        mark.className =
          "note-highlight" + (covering.some((n) => n.unread) ? " unread" : "");
        mark.dataset.note = covering[0].id;
        marks.set(mark, covering);
        mark.dataset.noteIds = covering.map(note => note.id).join(" ");
        mark.addEventListener("open-reply", event => {
          const note = covering.find(n => n.id === (event as CustomEvent<string>).detail);
          if (!note) return;
          overlayRange = document.createRange();
          overlayRange.selectNodeContents(mark);
          open(note, note, undefined, true);
        });
        mark.title = covering
          .map((n) => n.messages.at(-1)?.body ?? n.quote)
          .join("\n");
        const showPreview = () => {
          if (suppressPreview) { suppressPreview = false; return; }
          clearTimeout(timer);
          preview.textContent = mark.title;
          overlayRange = document.createRange();
          overlayRange.selectNodeContents(mark);
          preview.hidden = false;
          place(preview);
        };
        mark.onpointerenter = mark.onfocus = showPreview;
        mark.onpointerleave = mark.onblur = () => {
          timer = setTimeout(() => { preview.hidden = true; }, 180);
        };
        preview.onpointerenter = () => clearTimeout(timer);
        preview.onpointerleave = () => { preview.hidden = true; };
        const activate = () => {
          overlayRange = document.createRange();
          overlayRange.selectNodeContents(mark);
          const note = covering[0];
          open(note, note);
          for (const other of covering.slice(1))
            control(editor, other.quote, "↗", () => open(other, other));
        };
        mark.onclick = (e) => {
          if (getSelection()?.isCollapsed) {
            e.preventDefault();
            activate();
          }
        };
        mark.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            activate();
          }
        };
        fragment.append(mark);
      }
      leaf.replaceWith(fragment);
    }
    updateUnread();
    // A legacy selection may consist entirely of Markdown delimiters that no
    // longer have visible glyphs. Keep its exchange reachable without moving it.
    for (const note of records) {
      if (![...marks.values()].some((covering) => covering.includes(note))) {
        const fallback = document.createElement("button");
        fallback.textContent = "✎ Note on formatting: " + note.quote;
        fallback.onclick = () => open(note, note);
        panel?.append(fallback);
      }
    }
    function capture(range?: Range) {
      const selection = window.getSelection();
      if (!range && selection?.rangeCount) range = selection.getRangeAt(0);
      if (!range || range.collapsed) return;
      if (
        !el.contains(range.startContainer) ||
        !el.contains(range.endContainer)
      )
        return;
      const before = range.cloneRange();
      before.selectNodeContents(el);
      before.setEnd(range.startContainer, range.startOffset);
      const visibleStart = before.toString().length;
      const visibleEnd = visibleStart + range.toString().length;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let offset = 0,
        start: number | undefined,
        end: number | undefined;
      while (walker.nextNode()) {
        const leaf = walker.currentNode as Text;
        const base = mapped.get(leaf);
        if (
          base !== undefined &&
          offset < visibleEnd &&
          offset + leaf.length > visibleStart
        ) {
          start ??= base + Math.max(0, visibleStart - offset);
          end = base + Math.min(leaf.length, visibleEnd - offset);
        }
        offset += leaf.length;
      }
      if (start === undefined || end === undefined) return;
      const activeBox = active?.isConnected ? active.querySelector("textarea") : null;
      if (activeBox?.value && !active?.hidden) {
        activeBox.focus({ preventScroll: true });
        return;
      }
      const quote = value.slice(start, end);
      if (!quote.trim()) return;
      const anchor = { moduleId, field, start, end, quote };
      const existing = records.find((n) => n.start === start && n.end === end);
      if (typeof Highlight !== "undefined")
        CSS.highlights.set("note-selection", new Highlight(range.cloneRange()));
      overlayRange = range.cloneRange();
      open(anchor, existing);
    }
    let touch: AbortController | undefined;
    let down: { range: Range; x: number; y: number } | undefined;
    el.addEventListener("click", (event) => {
      if (!getSelection()?.isCollapsed || (active === editor && !editor.hidden)) event.preventDefault();
    });
    el.onpointerdown = (e) => {
      down = undefined;
      preview.hidden = true;
      for (const mark of marks.keys()) mark.removeAttribute("tabindex");
      if (e.pointerType === "mouse" && e.button === 0) {
        const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
        if (range && el.contains(range.startContainer))
          down = { range, x: e.clientX, y: e.clientY };
      }
      clearTimeout(timer);
      touch?.abort();
    };
    el.onpointermove = (e) => {
      // Finish a drag at adjacent citations without retargeting simple highlight clicks.
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4)
        el.setPointerCapture(e.pointerId);
    };
    el.onpointerup = (e) => {
      if (e.pointerType !== "touch") {
        if (
          down &&
          window.getSelection()?.isCollapsed &&
          Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4
        ) {
          const end = document.caretRangeFromPoint?.(e.clientX, e.clientY);
          if (end && el.contains(end.startContainer)) {
            const [first, last] =
              down.range.compareBoundaryPoints(Range.START_TO_START, end) <= 0
                ? [down.range, end]
                : [end, down.range];
            const range = first.cloneRange();
            range.setEnd(last.startContainer, last.startOffset);
            capture(range);
          }
        } else capture();
        down = undefined;
        return;
      }
      touch = new AbortController();
      const settle = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          touch?.abort();
          if (el.isConnected) capture();
        }, 600);
      };
      document.addEventListener("selectionchange", settle, {
        signal: touch.signal,
      });
      settle();
    };
    document.addEventListener("keydown", e => {
      if (e.key === "Tab") for (const mark of marks.keys()) mark.tabIndex = 0;
    }, { signal: lifetime.signal });
    el.onkeydown = (e) => {
      const selection = window.getSelection();
      if (!selection || e.target !== el) return;
      if (e.key === "Enter" && !selection.isCollapsed) {
        e.preventDefault();
        capture();
        return;
      }
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key))
        return;
      e.preventDefault();
      if (!el.contains(selection.focusNode)) selection.collapse(el, 0);
      selection.modify(
        e.shiftKey ? "extend" : "move",
        ["ArrowLeft", "ArrowUp"].includes(e.key) ? "backward" : "forward",
        ["ArrowLeft", "ArrowRight"].includes(e.key) ? "word" : "sentence",
      );
    };
  }
  return bind;
}
