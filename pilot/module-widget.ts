import { updatePointers } from "./update-pointers";
import { renderPdf, type PdfBlock } from "./pdf-layout.js";
import { insertFigures, type PdfFigure } from "./figure-widget.js";
import { readSavedModule, referenceSavedText } from "./saved-module.js";
import { visualizer } from "./visualizer-widget.js";
import { visualizerDocument } from "./visualizer.js";
import { freeTextWidget, mergeWrittenAttempts } from "./free-text-widget";
import type { Attempt } from "./modules";
import { actionButton, setButtonLoading } from "./ui";
import { markdown } from "./markdown";
import { citations, type SourcePreview } from "./citation-widget";
import type { App } from "@modelcontextprotocol/ext-apps";
import type { PresentedModule } from "./modules";

import { noteWidget, updateNoteThread } from "./note-widget";
import type { Note, Passage } from "./notes";
import { moduleMessaging } from "./module-messaging";

export function mountModules(
  app: App,
  root: HTMLElement,
  connect: () => Promise<void>,
) {
  const messaging = moduleMessaging(app);
  const visualSteps = new Map<string, number>();
  const pinnedStandaloneArticles = new Map<string, HTMLElement>();

  function pinStandaloneArticles() {
    pinnedStandaloneArticles.clear();
    for (const article of root.querySelectorAll<HTMLElement>("article")) {
      const moduleId = article.querySelector("[data-module-id]")?.getAttribute("data-module-id");
      if (!moduleId) continue;
      const mod = modules.find((m) => m.id === moduleId);
      if (mod?.type !== "visualizer") continue;
      let html: string | undefined;
      try {
        html = visualizerDocument(mod.content.html);
      } catch {
        continue;
      }
      if (!html || html !== mod.content.html) continue;
      if (!article.querySelector(".visualizer[data-standalone-document]")) continue;
      pinnedStandaloneArticles.set(moduleId, article);
    }
  }

  function patchStandaloneArticle(article: HTMLElement, module: PresentedModule & { type: "visualizer" }) {
    const heading = article.querySelector("h2 span");
    if (heading) heading.textContent = module.content.title;
    const description = article.querySelector<HTMLElement>(`section[data-module-id="${CSS.escape(module.id)}"] > div > div`);
    if (description) {
      description.textContent = module.content.description;
      passage(description, module.id, "text");
    }
    const diagram = article.querySelector<HTMLButtonElement>("button[data-diagram]");
    if (diagram) {
      diagram.dataset.diagram = module.id;
      diagram.onclick = () => void toggleDiagram(module.id);
    }
    const card = article.querySelector<HTMLElement>(`section[data-module-id="${CSS.escape(module.id)}"]`);
    card?.querySelectorAll("footer").forEach((footer) => footer.remove());
    const notice = notices.get(module.id);
    if (notice && card) {
      const message = document.createElement("footer");
      message.setAttribute("role", "status");
      message.dataset.progressStatus = "true";
      const detail = document.createElement("span");
      detail.textContent = notice;
      message.append(detail);
      card.append(message);
    }
    if (card && continued.has(module.id) && progressRetries.has(module.id)) {
      button("Retry saving progress", card, () => { void progressRetries.get(module.id)?.(); }).dataset.progressRetry = "true";
    }
    const citationHost = (description ?? article.querySelector("h2 span")) as HTMLElement | null;
    citationHost?.nextElementSibling?.classList.contains("citations") && citationHost.nextElementSibling.remove();
    citationHost?.after(citations(app, module.knowledgeSourceRefs, evidencePreviews.get(module.id), evidenceUrls.get(module.id)));
  }
  let selectedDiagram: string | undefined;
  let fullscreen = false;
  let requestingMode = false;
  let modeRevision = 0;

  function updateDiagramControls() {
    const supported = app.getHostContext()?.availableDisplayModes?.includes("fullscreen");
    for (const control of root.querySelectorAll<HTMLButtonElement>("button[data-diagram]")) {
      const expanded = fullscreen && selectedDiagram === control.dataset.diagram;
      control.parentElement!.classList.toggle("expanded", expanded);
      control.hidden = !supported && !expanded;
      control.title = expanded ? "Exit fullscreen" : "Expand diagram";
      control.setAttribute("aria-label", control.title);
      control.setAttribute("aria-expanded", String(expanded));
    }
  }

  function applyDiagramMode(mode: string) {
    const id = selectedDiagram;
    fullscreen = !!id && mode === "fullscreen";
    if (!fullscreen) selectedDiagram = undefined;
    updateDiagramControls();
    if (id) root.querySelector<HTMLButtonElement>('button[data-diagram="' + CSS.escape(id) + '"]')?.focus();
  }

  app.addEventListener("hostcontextchanged", context => {
    if (context.displayMode && selectedDiagram && (context.displayMode === "fullscreen") !== fullscreen) {
      modeRevision++;
      applyDiagramMode(context.displayMode);
    } else updateDiagramControls();
  });

  async function toggleDiagram(id: string) {
    if (requestingMode) return;
    requestingMode = true;
    const revision = modeRevision;
    selectedDiagram = id;
    try {
      const result = await app.requestDisplayMode({ mode: fullscreen ? "inline" : "fullscreen" });
      if (revision === modeRevision) applyDiagramMode(result.mode);
    } catch {
      if (revision === modeRevision) applyDiagramMode(fullscreen ? "fullscreen" : "inline");
    } finally {
      requestingMode = false;
    }
  }

  const notices = new Map<string, string>();
  let modules: PresentedModule[] = [];
  let sessionId: string | undefined;
  let revision = 0;
  let sessionVersion: string | undefined;
  let snapshotSignature = "";
  let refreshScheduled = false;
  let notes: Note[] = [];
  let continued = new Set<string>();
  const continuing = new Set<string>();
  const completionAttempts = new Map<string, string>();
  const progressRetries = new Map<string, () => Promise<void>>();
  let writes = Promise.resolve();
  // A failed acknowledgement retains its place; the same-ID retry releases later writes.
  const writeSlots = new Map<string, { ready: Promise<void>; complete: () => void }>();
  async function write(request: Parameters<App["callServerTool"]>[0]) {
    const key = request.name + ":" + request.arguments?.moduleId + (request.arguments?.continue ? ":continue" : "");
    let slot = writeSlots.get(key);
    if (!slot) {
      const ready = writes;
      let complete!: () => void;
      writes = new Promise<void>(resolve => { complete = resolve; });
      slot = { ready, complete };
      writeSlots.set(key, slot);
    }
    await slot.ready;
    const response = await app.callServerTool(request);
    if (response.isError) throw Error("Could not confirm progress.");
    const moduleId = String(request.arguments?.moduleId);
    const expected = optimisticAttempts.get(moduleId) ?? (typeof request.arguments?.answer === "string" && typeof request.arguments?.attemptId === "string" ? request.arguments.attemptId : undefined);
    if (request.name === "answer_question" && expected) {
      const saved = (response.structuredContent?.modules as PresentedModule[] | undefined)?.find(m => m.id === moduleId);
      if (!saved?.attempts.some(attempt => attempt.id === expected)) throw Error("Could not confirm the saved answer.");
    }
    if (typeof response._meta?.attemptEvents === "string") grants.set(moduleId, response._meta.attemptEvents);
    revision++;
    slot.complete();
    writeSlots.delete(key);
    return response;
  }
  const submissions = new Map<string, {
    attemptId: string; navigation: number; scroll: number; height: number;
    viewport: ReturnType<typeof visibleViewport>;
  }>();
  const freeText = freeTextWidget(app, write, ({ moduleId, id }, saving, failed) => {
    if (saving) submissions.set(moduleId, { attemptId: id, navigation, scroll: scrollY, height: innerHeight, viewport: visibleViewport() });
    if (failed) submissions.delete(moduleId);
    if (!saving && !failed) continued.add(moduleId);
    if (saving) pending.add(moduleId); else pending.delete(moduleId);
    if (failed) failures.set(moduleId, "Could not confirm the saved answer."); else failures.delete(moduleId);
    render();
  }, (element, moduleId, field) => passage(element, moduleId, field), () => JSON.stringify(notes), () => Boolean(sessionId), () => widgetKey);
  const optimisticAttempts = new Map<string, string>();
  let navigation = 0;
  window.addEventListener("blur", () => navigation++);
  document.addEventListener("visibilitychange", () => navigation++);
  window.addEventListener("touchmove", () => navigation++, { passive:true });
  window.addEventListener("pointerdown", () => navigation++);
  // Count the initiating shortcut before its target captures the submission state.
  window.addEventListener("keydown", () => navigation++, { capture: true });
  window.addEventListener("wheel", () => navigation++, { passive: true });
  let widgetKey: string | undefined;
  const bindNote = noteWidget(
    async (change) => {
      if (!widgetKey) throw Error("Notes unavailable.");
      const beforeSave = notes;
      const response = await app.callServerTool({
        name: "save_note",
        arguments: { ...change, widgetKey },
      });
      if (response.isError)
        throw Error("Could not save. Try again.");
      const updated = response.structuredContent?.note as Note | undefined;
      if (!updated) throw Error("Could not confirm the saved note.");
      let previous = beforeSave.find(n => n.id === updated.id);
      let current = notes.find(n => n.id === updated.id);
      let saved = updated;
      while (current && current !== previous) {
        const messages = new Map(saved.messages.map(message => [message.id, message]));
        const before = new Map(previous?.messages.map(message => [message.id, message.body]));
        // Arrival order cannot date competing edits. Read the committed note under the same widget grant.
        const conflict = current.messages.some(message => {
          const other = messages.get(message.id);
          return other && other.body !== message.body && (saved === updated || before.get(message.id) !== message.body);
        });
        if (conflict) {
          previous = current;
          const fresh = await app.callServerTool({ name: "save_note", arguments: { noteId: saved.id, widgetKey } });
          const note = fresh.structuredContent?.note as Note | undefined;
          if (fresh.isError || note?.id !== saved.id) throw Error("Could not confirm the saved note. Try again.");
          saved = note;
          current = notes.find(n => n.id === saved.id);
          continue;
        }
        for (const message of current.messages)
          if (!messages.has(message.id)) messages.set(message.id, message);
        saved = { ...saved, unread: current.unread, messages: [...messages.values()] };
        break;
      }
      revision++;
      notes = [...notes.filter(n => n.id !== saved.id), saved];
      return saved;
    },
    () => render(),
    id => notes.find(note => note.id === id),
  );
  function passage(el: HTMLElement, moduleId: string, field: Passage["field"]) {
    const source = el.textContent ?? "";
    if (field.startsWith("answer:")) {
      if (!widgetKey) { el.remove(); return; }
      el.classList.add("written-answer-passage", "markdown");
      bindNote(el, moduleId, field, notes, source);
      return;
    }
    const blocks = field === "text" && layouts.get(moduleId);
    const positions = blocks && blocks.length ? renderPdf(el, source, blocks) : markdown(el, source, field !== "text");
    if (field === "text") insertFigures(el, positions, figures.get(moduleId) ?? [], async figure => {
      const module = modules.find(m => m.id === moduleId);
      if (module?.type !== "text" || !module.content.knowledgeSourceId) throw Error("Source unavailable");
      const response = await app.callServerTool({ name: "read_knowledge_source", arguments: {
        knowledgeSourceId: module.content.knowledgeSourceId, anchor: { type: "pdf", page: figure.page },
      } });
      const links = response._meta?.figures;
      const fresh = Array.isArray(links) && links.find(f => f.page === figure.page && f.pageOffset === figure.pageOffset);
      if (!fresh || typeof fresh.url !== "string" || new URL(fresh.url).origin !== new URL(figure.url).origin)
        throw Error("Figure unavailable");
      return fresh.url;
    });
    if (widgetKey) bindNote(el, moduleId, field, notes, source, positions);
  }
  let receivedResult = false;
  const layouts = new Map<string,PdfBlock[]>();
  const figures = new Map<string, PdfFigure[]>();
  const evidencePreviews = new Map<string, (SourcePreview | null)[]>();
  const evidenceUrls = new Map<string, (string | null)[]>();
  const grants = new Map<string, string>();
  const streams = new Map<string, { source: EventSource; failed: boolean; timer?: ReturnType<typeof setTimeout> }>();
  const renewing = new Set<string>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let hidden = false;
  function outstanding(module: PresentedModule) {
    const latest = module.attempts.at(-1);
    return module.type === "freeText" && latest?.answer !== undefined && !latest.assessment &&
      !pending.has(module.id) && !failures.has(module.id) ? latest : undefined;
  }
  function stop(url: string) {
    const stream = streams.get(url);
    if (!stream) return;
    streams.delete(url);
    clearTimeout(stream.timer);
    stream.source.close();
  }
  function syncStreams() {
    if (sessionId) return;
    const needed = new Set<string>();
    const active = new Set<string>();
    for (const module of modules) {
      const url = grants.get(module.id);
      const attempt = outstanding(module);
      if (hidden || !attempt) continue;
      active.add(attempt.id);
      if (url) needed.add(url);
      else void reconnect(module, attempt);
    }
    for (const [id, timer] of retryTimers) if (!active.has(id)) {
      clearTimeout(timer);
      retryTimers.delete(id);
    }
    for (const url of streams.keys()) if (!needed.has(url)) stop(url);
    for (const url of needed) {
      if (streams.has(url)) continue;
      const source = new EventSource(url);
      const stream: NonNullable<ReturnType<typeof streams.get>> = { source, failed: false };
      streams.set(url, stream);
      const fail = () => {
        if (streams.get(url) !== stream || stream.failed) return;
        stream.failed = true;
        for (const module of modules) {
          const attempt = outstanding(module);
          if (grants.get(module.id) === url && attempt) void reconnect(module, attempt);
        }
      };
      source.onerror = () => {
        if (streams.get(url) !== stream) return;
        stream.timer ??= setTimeout(fail, source.readyState === EventSource.CLOSED ? 2000 : 12000);
      };
      source.onmessage = event => {
        if (streams.get(url) !== stream) return;
        let attempts: Attempt[];
        try { attempts = JSON.parse(event.data).attempts; } catch { return; }
        if (!Array.isArray(attempts)) return;
        clearTimeout(stream.timer);
        stream.timer = undefined;
        let changed = stream.failed;
        stream.failed = false;
        for (const module of modules) {
          if (module.type !== "freeText" || grants.get(module.id) !== url) continue;
          for (const incoming of attempts.filter(a => a.moduleId === module.id)) {
            const known = module.attempts.find(a => a.id === incoming.id);
            if (known && known.answer === incoming.answer && incoming.assessment && !known.assessment) {
              known.assessment = incoming.assessment;
              changed = true;
            } else if (!known && incoming.previousAttemptId === module.attempts.at(-1)?.id) {
              module.attempts.push(incoming);
              changed = true;
            }
          }
        }
        if (changed) render();
      };
    }
  }
  window.addEventListener("pagehide", () => { hidden = true; syncStreams(); });
  window.addEventListener("pageshow", () => { hidden = false; syncStreams(); });
  async function reconnect(module: PresentedModule, attempt: Attempt) {
    if (renewing.has(attempt.id) || retryTimers.has(attempt.id)) return;
    renewing.add(attempt.id);
    let recovered = false;
    let changed = false;
    try {
      const response = await app.callServerTool({ name: "answer_question", arguments: {
        moduleId: module.id, attemptId: attempt.id, answer: attempt.answer, previousAttemptId: attempt.previousAttemptId,
      } });
      const current = modules.find(m => m.id === module.id);
      if (response.isError || !current || outstanding(current)?.id !== attempt.id) return;
      const saved = (response.structuredContent?.modules as PresentedModule[] | undefined)?.find(m => m.id === module.id);
      const durable = saved?.attempts.find(a => a.id === attempt.id && a.answer === attempt.answer);
      if (!saved || !durable) return;
      current.attempts = mergeWrittenAttempts(current.attempts, saved.attempts);
      changed = Boolean(durable.assessment);
      recovered = changed;
      const url = response._meta?.attemptEvents;
      if (typeof url === "string") {
        if (streams.get(url)?.failed) stop(url);
        grants.set(module.id, url);
        recovered = true;
      }
    } catch { /* Keep the saved attempt available for another retry. */ }
    finally {
      renewing.delete(attempt.id);
      if (recovered) {
        if (changed) render(); else syncStreams();
      } else if (!hidden && modules.some(m => outstanding(m)?.id === attempt.id)) {
        retryTimers.set(attempt.id, setTimeout(() => {
          retryTimers.delete(attempt.id);
          const current = modules.find(m => m.id === module.id);
          if (!hidden && current && outstanding(current)?.id === attempt.id &&
              (!grants.has(current.id) || streams.get(grants.get(current.id)!)?.failed)) void reconnect(current, attempt);
        }, 12000));
      }
    }
  }
  function rememberLinks(meta?: Record<string, unknown>) {
    if (typeof meta?.noteWidgetKey === "string") widgetKey = meta.noteWidgetKey;
    if (meta?.grading && typeof meta.grading === "object") {
      for (const [id, value] of Object.entries(meta.grading)) {
        if (value && typeof value === "object" && "correctIndices" in value && Array.isArray(value.correctIndices) && value.correctIndices.every((index: unknown) => typeof index === "number") && "rationale" in value && typeof value.rationale === "string") grading.set(id, { correctIndices: value.correctIndices, rationale: value.rationale });
      }
    }
    if (meta?.layouts && typeof meta.layouts === "object") {
      for (const [id, blocks] of Object.entries(meta.layouts)) if (Array.isArray(blocks)) layouts.set(id,blocks);
    }
    if (meta?.figures && typeof meta.figures === "object") {
      for (const [id, entries] of Object.entries(meta.figures)) {
        if (Array.isArray(entries)) figures.set(id, entries.filter(f => f && Number.isSafeInteger(f.offset) && typeof f.label === "string" && typeof f.url === "string" && /^https?:\/\//.test(f.url)));
      }
    }
    const previews = meta?.evidencePreviews;
    if (previews && typeof previews === "object") {
      for (const [id, values] of Object.entries(previews)) {
        if (Array.isArray(values)) evidencePreviews.set(id, values);
      }
    }
    const urls = meta?.evidenceUrls;
    if (!urls || typeof urls !== "object") return;
    for (const [id, links] of Object.entries(urls)) {
      if (Array.isArray(links)) evidenceUrls.set(id, links);
    }
  }
  const grading = new Map<string, { correctIndices: number[]; rationale: string }>();
  const retries = new Map<string, () => Promise<void>>();
  const selections = new Map<string, number[]>();
  const pending = new Set<string>();
  const failures = new Map<string, string>();
  function apply(snapshot: Record<string, unknown> | undefined, rawText?: unknown, refresh = false) {
    if (!Array.isArray(snapshot?.modules)) return false;
    if (Array.isArray(snapshot.continuedModuleIds))
      continued = new Set([
        ...continued,
        ...(snapshot.continuedModuleIds as string[]),
      ]);
    if (Array.isArray(snapshot.notes)) {
      notes = snapshot.notes as Note[];
      const editor = root.querySelector<HTMLElement>(".note-editor:not([hidden])");
      const thread = editor && notes.find(note => note.id === editor.dataset.noteId);
      if (editor && thread) updateNoteThread(editor, thread);
    }
    modules = (snapshot.modules.map(readSavedModule) as PresentedModule[]).map((incoming) => {
      if (incoming.type === "text" && rawText && typeof rawText === "object") {
        const body = (rawText as Record<string, unknown>)[incoming.id];
        if (typeof body === "string") incoming = { ...incoming, content: { ...incoming.content, rawText: body } };
      }
      const current = modules.find((m) => m.id === incoming.id);
      if (current?.type === "freeText" && incoming.type === "freeText") {
        incoming.attempts = mergeWrittenAttempts(current.attempts, incoming.attempts);
        return incoming;
      }
      return current && current.attempts.length > incoming.attempts.length
        ? current
        : incoming;
    });
    render(undefined, refresh);
    return true;
  }
  function button(label: string, parent: HTMLElement, onClick: () => void) {
    const el = actionButton(label, label.startsWith("Try") || label.startsWith("Retry") ? "↻" : "→");
    el.onclick = onClick;
    parent.append(el);
    return el;
  }
  function applyAnswer(
    response: Awaited<ReturnType<App["callServerTool"]>>,
    moduleId: string,
  ) {
    if (response.isError || !Array.isArray(response.structuredContent?.modules))
      throw Error();
    const updated = response.structuredContent.modules[0] as
      | PresentedModule
      | undefined;
    if (updated?.id !== moduleId) throw Error();
    const expected = optimisticAttempts.get(moduleId);
    if (expected && !updated.attempts.some(attempt => attempt.id === expected)) throw Error();
    optimisticAttempts.delete(moduleId);
    rememberLinks(response._meta);
    modules = modules.map((m) =>
      m.id === moduleId && updated.attempts.length >= m.attempts.length
        ? updated
        : m,
    );
    failures.delete(moduleId);
    selections.delete(moduleId);
    render(grading.has(moduleId) ? undefined : moduleId);
  }
  let deferredRender: ReturnType<typeof setTimeout> | undefined;
  function passageInteractionActive() {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    return Boolean((!selection?.isCollapsed && element?.closest(".markdown") && root.contains(element))
      || root.querySelector(".note-editor:not([hidden])"));
  }
  function revealModule(id: string, focusCard: boolean) {
    const card = root.querySelector<HTMLElement>('[data-module-id="' + CSS.escape(id) + '"]');
    if (!card) return;
    const target = card.closest("article")!;
    card.classList.add("module-reveal");
    if (focusCard) {
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: "instant", block: "start" });
    }
  }
  const lessonProgress = document.createElement("p");
  lessonProgress.className = "lesson-progress";
  lessonProgress.setAttribute("role", "status");
  lessonProgress.setAttribute("aria-label", "Lesson progress");
  root.prepend(lessonProgress);
  function render(focusModuleId?: string, refresh = false) {
    let retained: HTMLElement | null = null;
    syncStreams();
    const ready = [...submissions].filter(([moduleId, submitted]) => !pending.has(moduleId)
      && modules.find(m => m.id === moduleId)?.attempts.some(a => a.id === submitted.attemptId && a.assessment));
    const editingPassage = passageInteractionActive();
    if (editingPassage) for (const [moduleId] of ready) submissions.delete(moduleId);
    if (editingPassage) {
      if (deferredRender === undefined) deferredRender = setTimeout(() => {
        deferredRender = undefined;
        if (root.isConnected) render();
      }, 100);
      if (!refresh) return;
      const editor = root.querySelector<HTMLElement>(".note-editor:not([hidden])");
      retained = editor?.closest("article") ?? window.getSelection()?.anchorNode?.parentElement?.closest("article") ?? null;
      if (!retained) return;

    }
    if (refresh) pinStandaloneArticles();
    else pinnedStandaloneArticles.clear();
    if (!retained && deferredRender !== undefined) clearTimeout(deferredRender);
    if (!retained) deferredRender = undefined;
    const active = document.hasFocus() ? document.activeElement : null;
    const scroll = { x: window.scrollX, y: window.scrollY };
    const lessonScroller = document.scrollingElement;
    const hostScrollsLesson = lessonScroller && lessonScroller.scrollHeight <= lessonScroller.clientHeight;
    const selection = active instanceof HTMLTextAreaElement ? [active.selectionStart, active.selectionEnd] : undefined;
    const activeCard = active?.closest<HTMLElement>("[data-module-id]");
    const focusPath: number[] = [];
    let child = active;
    while (child && activeCard && child !== activeCard) {
      const parent = child.parentElement;
      if (!parent) break;
      focusPath.unshift(Array.from(parent.children).indexOf(child));
      child = parent;
    }
    // Diagram label measurement forces layout. Keep the current lesson mounted until the replacement is ready.
    const contents = document.createDocumentFragment();
    let focusTarget: HTMLElement | undefined;
    if (!modules.length)
      contents.textContent =
        "No study modules have been saved yet. Ask for a Supervisor browser upload link, upload your PDF there, then return to chat. A chat attachment alone does not confirm an upload. Earlier chapter records remain saved but are not displayed as modules.";
    const questions = modules.filter(
      (module) => module.type === "multipleChoice" || module.type === "freeText",
    );
    const answered = questions.filter(
      (question) => question.attempts.length > 0,
    ).length;
    let progressText = questions.length ? answered + " of " + questions.length + " answered" : "";
    const saving = questions.filter(q => pending.has(q.id)).length;
    const failed = questions.filter(q => failures.has(q.id)).length;
    progressText += [saving && `${saving} saving`, failed && `${failed} not confirmed`].filter(Boolean).map(text => " · " + text).join("");
    const currentIndex = modules.findIndex(m => {
      const submitted = submissions.get(m.id);
      return !continued.has(m.id) || (submitted && !m.attempts.some(a => a.id === submitted.attemptId && a.assessment));
    });
    const visible =
      currentIndex < 0 ? modules : modules.slice(0, currentIndex + 1);
    let questionNumber = 0;
    for (const module of visible) {
      const reading = module.type === "text" || module.type === "visualizer";
      if (!reading) questionNumber++;
      if (retained?.querySelector("[data-module-id]")?.getAttribute("data-module-id") === module.id) {
        contents.append(document.createComment("Retain the active passage"));
        continue;
      }
      const pinnedArticle = pinnedStandaloneArticles.get(module.id);
      if (pinnedArticle && module.type === "visualizer") {
        patchStandaloneArticle(pinnedArticle, module);
        continue;
      }
      const card = document.createElement("section");
      card.dataset.moduleId = module.id;
      card.tabIndex = -1;
      const heading = document.createElement("h2");
      const prompt = document.createElement("span");
      prompt.textContent = module.type === "text" ? "Text" : module.type === "visualizer" ? module.content.title : module.content.prompt;
      heading.append(prompt);
      heading.setAttribute("aria-label", prompt.textContent);
      let citationPassage: HTMLElement = prompt;
      const panel = document.createElement("article");
      const header = document.createElement("header");
      const mark = document.createElement("b");
      mark.textContent = "S";
      mark.setAttribute("aria-hidden", "true");
      header.append(mark);
      if (reading) header.append(heading);
      panel.append(header, card);
      contents.append(panel);
      if (!reading) {
        const label = document.createElement("small");
        label.textContent = "Question " + questionNumber;
        header.append(label);
        heading.className = "question-prompt";
        card.append(heading);
        passage(prompt, module.id, "prompt");
      }
      if (module.id === focusModuleId) {
        heading.tabIndex = -1;
        focusTarget = heading;
      }
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      if (reading) {
        if (module.type === "visualizer") {
          const diagram = visualizer(module.content, visualSteps.get(module.id) ?? 0, (step) => visualSteps.set(module.id, step));
          if (diagram.childElementCount) {
            let control = diagram.querySelector<HTMLButtonElement>("button[data-diagram]");
            if (!control) {
              control = document.createElement("button");
              control.type = "button";
              control.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7"/></svg>';
              diagram.prepend(control);
            }
            control.dataset.diagram = module.id;
            control.onclick = () => void toggleDiagram(module.id);
          }
          card.append(diagram);
        }
        const paragraph = document.createElement("div");
        const text = document.createElement("div");
        text.textContent = module.type === "text" ? module.content.rawText : module.content.description;
        paragraph.append(text);
        card.append(paragraph);
        citationPassage = text;
        passage(text, module.id, "text");
      } else if (module.type === "freeText") {
        card.append(freeText(module));

      } else {
        const previous = module.attempts.at(-1);
        const graded = previous;
        const choices = document.createElement("fieldset");
        heading.id = "question-" + module.id;
        choices.setAttribute("aria-labelledby", heading.id);
        choices.disabled =
          Boolean(graded) || pending.has(module.id) || failures.has(module.id);
        card.append(choices);
        const multiple = (grading.get(module.id)?.correctIndices ?? graded?.correctIndices ?? []).length > 1;
        let submitButton: HTMLButtonElement | undefined;
        let submitAnswer: () => Promise<void> = async () => {};
        module.content.choices.forEach((text, index) => {
          const row = document.createElement("div");
          row.setAttribute("role", multiple ? "checkbox" : "button");
          if (multiple) row.setAttribute("aria-checked", String((graded?.choiceIndices ?? selections.get(module.id) ?? []).includes(index)));
          row.tabIndex = choices.disabled ? -1 : 0;
          row.setAttribute("aria-disabled", String(choices.disabled));
          const submit = () => {
            if (choices.disabled || getSelection()?.toString()) return;
            if (multiple) {
              const selected = selections.get(module.id) ?? [];
              const next = selected.includes(index) ? selected.filter(value => value !== index) : [...selected, index].sort((a, b) => a - b);
              selections.set(module.id, next);
              row.setAttribute("aria-checked", String(next.includes(index)));
              if (submitButton) submitButton.disabled = next.length === 0;
            } else {
              selections.set(module.id, [index]);
              void submitAnswer();
            }
          };
          let pointerStart: { x: number; y: number } | undefined;
          let selectedText = false;
          row.addEventListener("pointerdown", event => {
            pointerStart = { x: event.clientX, y: event.clientY };
            selectedText = false;
          }, true);
          row.addEventListener("pointerup", event => {
            selectedText = Boolean(getSelection()?.toString()) || Boolean(pointerStart &&
              Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 4);
            pointerStart = undefined;
          }, true);
          row.onclick = () => { if (!selectedText) submit(); selectedText = false; };
          row.onkeydown = event => {
            if ((event.key === "Enter" || event.key === " ") && !event.repeat && !getSelection()?.toString()) {
              event.preventDefault(); submit();
            }
          };
          if (multiple) {
            const check = document.createElement("span");
            check.className = "choice-checkbox";
            check.setAttribute("aria-hidden", "true");
            check.textContent = "✓";
            row.append(check);
          }
          const label = document.createElement("span");
          label.textContent = text;
          row.append(label);
          if (
            graded &&
            (graded.correctIndices.includes(index) || graded.choiceIndices.includes(index))
          ) {
            const correct = graded.correctIndices.includes(index);
            row.className = correct ? "correct" : "incorrect";
            const mark = document.createElement("small");
            mark.textContent = correct ? (graded.choiceIndices.includes(index) ? "Correct selection" : "Missed correct answer") : "Wrong selection";
            row.append(mark);
          }
          choices.append(row);
          passage(label, module.id, ("choice" + index) as Passage["field"]);
        });
        card.append(status);
        if (graded) {
          status.className = graded.correct ? "correct" : "incorrect";
          status.textContent = graded.correct
            ? "Correct. "
            : "Answer: " + graded.correctIndices.map(index => module.content.choices[index]).join(", ") + ". ";
          const rationale = document.createElement("span");
          rationale.textContent = graded.rationale;
          status.append(rationale);
          passage(rationale, module.id, "rationale");
          if (module.id === focusModuleId) {
            status.tabIndex = -1;
            focusTarget = status;
          }
        } else {
          submitAnswer = async () => {
            if (pending.has(module.id)) return;
            const choiceIndices = selections.get(module.id);
            if (!choiceIndices?.length) {
              status.textContent = "Choose an answer.";
              return;
            }
            const attemptId = crypto.randomUUID();
            pending.add(module.id);
            choices.disabled = true;

            status.textContent = "";
            const local = widgetKey ? grading.get(module.id) : undefined;
            if (local) {
              optimisticAttempts.set(module.id, attemptId);
              module.attempts.push({ id: attemptId, moduleId: module.id, attemptedAt: new Date().toISOString(), choiceIndices, correctIndices: local.correctIndices, rationale: local.rationale, correct: choiceIndices.length === local.correctIndices.length && choiceIndices.every((index, i) => index === local.correctIndices[i]) });
              render();
            }
            const save = async () => {
              pending.add(module.id); failures.delete(module.id); render();
              try {
              const response = await write({
                name: "answer_question",
                arguments: { moduleId: module.id, attemptId, choiceIndices },
              });
              pending.delete(module.id);
              applyAnswer(response, module.id);
              retries.delete(module.id);
            } catch {
              pending.delete(module.id);
              failures.set(module.id, "Could not confirm the saved answer.");
              render(local ? undefined : module.id);
            }
            };
            retries.set(module.id, save);
            await save();
          };
        }
        if (multiple) {
          submitButton = button("Submit", card, () => { void submitAnswer(); });
          setButtonLoading(submitButton, pending.has(module.id));
          submitButton.disabled = choices.disabled || !selections.get(module.id)?.length;
        }
        const failure = failures.get(module.id);
        if (failure) {
          const message = document.createElement("p");
          message.setAttribute("role", "status");
          message.textContent = failure;
          card.append(message);
          if (retries.has(module.id)) button("Retry saving answer", card, () => { void retries.get(module.id)?.(); });
        }
      }
      if (
        reading ||
        (module.type === "multipleChoice" && module.attempts.length > 0 &&
          (!pending.has(module.id) || grading.has(module.id)) &&
          !failures.has(module.id))
      ) {
        const next = modules[modules.indexOf(module) + 1];
        if (!continued.has(module.id)) {
          const graded = module.type === "multipleChoice" ? module.attempts.at(-1) : undefined;
          const attemptId = graded?.id ?? completionAttempts.get(module.id) ?? crypto.randomUUID();
          const saveProgress = async () => {
            if (continuing.has(module.id)) return;
            completionAttempts.set(module.id, attemptId);
            continuing.add(module.id);
            notices.delete(module.id);
            const firstReveal = !continued.has(module.id);
            if (next) continued.add(module.id);
            render();
            if (next && firstReveal) {
              revealModule(next.id, !passageInteractionActive());
            }
            try {
              optimisticAttempts.set(module.id, attemptId);
              const response = await write({
                name: "answer_question",
                arguments: { moduleId: module.id, attemptId, continue: true, widgetKey, ...(graded && { choiceIndices: graded.choiceIndices }) },
              });
              const updated = (response.structuredContent?.modules as unknown[]).map(readSavedModule) as PresentedModule[];
              modules = modules.map(m => m.id === module.id ? { ...m, attempts: updated[0].attempts } as PresentedModule : m);
              optimisticAttempts.delete(module.id);
              continued.add(module.id);
              notices.delete(module.id);
              progressRetries.delete(module.id);
              if (!next && !sessionId) {
                await writes;
                if (pending.size || failures.size) throw Error();
                notices.set(module.id, "Requesting the next modules…");
                const sent = await messaging.sendMessage(
                  "Completed modules, results, and source references: " +
                  JSON.stringify(modules.map(referenceSavedText)) +
                  ". Based on my progress, create fresh modules or suggest a stopping point.",
                );
                notices.set(module.id, sent
                  ? "Request sent to chat. If it appears in the composer, press Send. A tutor reply has not been confirmed."
                  : "These modules are saved. Say “continue” in chat; the host could not confirm the request.");
              }
            } catch {
              notices.set(module.id, "Could not confirm progress. Retry saving progress safely.");
              progressRetries.set(module.id, saveProgress);
            } finally {
              continuing.delete(module.id);
              if (next) {
                const currentCard = root.querySelector<HTMLElement>('[data-module-id="' + module.id + '"]');
                currentCard?.querySelector("[data-progress-status]")?.remove();
                currentCard?.querySelector("[data-progress-retry]")?.remove();
                if (currentCard && notices.has(module.id)) {
                  const status = document.createElement("footer");
                  status.dataset.progressStatus = "true";
                  status.setAttribute("role", "status");
                  status.textContent = notices.get(module.id)!;
                  currentCard.append(status);
                }
                if (currentCard && progressRetries.has(module.id)) {
                  const retry = button("Retry saving progress", currentCard, () => { void saveProgress(); });
                  retry.dataset.progressRetry = "true";
                }
              } else render();
            }
          };
          const advance = button("Continue →", card, () => { void saveProgress(); });
          advance.classList.add("primary", "module-continue");
          setButtonLoading(advance, continuing.has(module.id));
        } else if (!next) {
          const footer = document.createElement("footer");
          footer.textContent =
            pending.size || failures.size || continuing.size || progressRetries.size
              ? "Saving progress must finish before continuing in chat."
              : sessionId ? "Progress saved." : "These modules are complete. Continue in chat when you are ready.";
          card.append(footer);
        }
      }
      if (continued.has(module.id) && progressRetries.has(module.id)) button("Retry saving progress", card, () => { void progressRetries.get(module.id)?.(); }).dataset.progressRetry = "true";
      const notice = notices.get(module.id);
      if (notice) {
        const message = document.createElement("footer");
        message.setAttribute("role", "status");
        message.dataset.progressStatus = "true";
        if (
          module.type === "multipleChoice" &&
          !pending.size && !failures.size && !continuing.size && !progressRetries.size &&
          questions.every((question) => question.type === "multipleChoice" && question.attempts.length)
        ) {
          const correct = questions.filter(
            (question) => question.type === "multipleChoice" && question.attempts.at(-1)?.correct,
          ).length;
          const score = document.createElement("strong");
          score.textContent =
            "Set complete, " +
            correct +
            " of " +
            questions.length +
            " correct.";
          message.append(score);
        }
        const detail = document.createElement("span");
        detail.textContent = notice;
        message.append(detail);
        card.append(message);
      }
      citationPassage.after(citations(app, module.knowledgeSourceRefs, evidencePreviews.get(module.id), evidenceUrls.get(module.id)));
    }
    const pinnedNodes = new Set(pinnedStandaloneArticles.values());
    for (const child of Array.from(root.childNodes)) {
      if (child === retained || child === lessonProgress || pinnedNodes.has(child as HTMLElement)) continue;
      child.remove();
    }
    if (lessonProgress.textContent !== progressText) lessonProgress.textContent = progressText;
    if (retained) {
      // Never detach the passage holding a selection or the open note composer.
      let before = true;
      for (const child of Array.from(contents.childNodes)) {
        if (child.nodeType === Node.COMMENT_NODE) before = false;
        else root.insertBefore(child, before ? retained : null);
      }
    } else root.append(contents);
    updateDiagramControls();
    focusTarget?.focus();
    if (!focusModuleId && active instanceof HTMLElement && active.isConnected) {
      active.focus({ preventScroll: true });
      if (active instanceof HTMLTextAreaElement && selection) active.setSelectionRange(selection[0], selection[1]);
      if (window.scrollX !== scroll.x || window.scrollY !== scroll.y) window.scrollTo(scroll.x, scroll.y);
    } else if (!focusModuleId && activeCard) {
      let target: Element | undefined | null = root.querySelector('[data-module-id="' + activeCard.dataset.moduleId + '"]');
      for (const index of focusPath) target = target?.children[index];
      if (target instanceof HTMLElement && target.tagName === active?.tagName && target.textContent === active.textContent) target.focus({ preventScroll: true });
    }
    for (const [moduleId, submitted] of ready) {
      submissions.delete(moduleId);
      const focusedModule = activeCard?.dataset.moduleId;
      const viewport = visibleViewport();
      if (editingPassage || active?.matches("textarea:enabled, [contenteditable=true]")
        || (focusedModule && focusedModule !== moduleId) || document.hidden || navigation !== submitted.navigation
        || Math.abs(scroll.y - submitted.scroll) >= 2 || Math.abs(viewport.top - submitted.viewport.top) >= 2
        || (innerHeight === submitted.height && Math.abs(viewport.bottom - submitted.viewport.bottom) >= 2)
        || viewport.bottom <= viewport.top) continue;
      const heading = root.querySelector<HTMLElement>('[data-assessment-id="' + CSS.escape(submitted.attemptId) + '"]');
      const feedback = heading?.parentElement;
      if (!heading || !feedback) continue;
      const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
      heading.focus({ preventScroll: true });
      // With a content-sized frame, scrolling belongs to the enclosing host.
      if (hostScrollsLesson && (viewport.top > 0 || viewport.bottom < innerHeight))
        feedback.scrollIntoView({ block: "start", inline: "nearest", behavior });
      else window.scrollBy({ top: feedback.getBoundingClientRect().top - viewport.top, behavior });
    }
  }
  async function refreshSession() {
    try {
      if (!sessionId || document.hidden || !root.isConnected) return;
      const id = sessionId;
      const startedAtRevision = revision;
      const response = await app.callServerTool({ name: "show_session", arguments: { sessionId: id, version: sessionVersion } });
      if (startedAtRevision !== revision || id !== sessionId || response.isError || !response.structuredContent) return;
      if (!Array.isArray(response.structuredContent.modules)) return;
      if (pending.size || continuing.size || optimisticAttempts.size) return;
      sessionVersion = typeof response._meta?.version === "string" ? response._meta.version : undefined;
      const signature = JSON.stringify(response.structuredContent);
      if (signature === snapshotSignature) return;
      rememberLinks(response._meta);
      apply(response.structuredContent, response._meta?.rawText, true);
      snapshotSignature = signature;
    } catch { /* Reconnect on the next refresh. */ }
    finally { if (root.isConnected && sessionId) setTimeout(refreshSession, 6000); }
  }
  const visibleViewport = updatePointers(root, () => ({ modules, notes }), async destination => {
    if (!widgetKey) throw Error("Widget unavailable.");
    if (destination.noteId) {
      const response = await app.callServerTool({ name: "save_note", arguments: { noteId: destination.noteId, observedReplyId: destination.id, widgetKey } });
      const note = response.structuredContent?.note as Note | undefined;
      if (response.isError || !note) throw Error("Reply unavailable.");
      const current = notes.find(n => n.id === note.id);
      const message = current?.messages.find(m => m.id === destination.id);
      if (current && message) {
        message.seen = true;
        current.unread = current.messages.some(m => m.author === "agent" && !m.seen);
        for (const mark of root.querySelectorAll('[data-note-ids~="' + CSS.escape(current.id) + '"]')) mark.closest(".markdown")?.dispatchEvent(new Event("note-seen"));
      }
    } else {
      const response = await app.callServerTool({ name: "answer_question", arguments: { moduleId: destination.moduleId, attemptId: destination.id, observedAssessment: true, widgetKey } });
      if (response.isError) throw Error("Assessment unavailable.");
    }
  });
  app.ontoolresult = (r) => {
    revision++;
    if (r._meta?.polling && typeof r.structuredContent?.sessionId === "string") {
      sessionVersion = undefined;
      sessionId = r.structuredContent.sessionId;
      snapshotSignature = JSON.stringify(r.structuredContent);
      if (!refreshScheduled) { refreshScheduled = true; setTimeout(refreshSession, 6000); }
    }
    rememberLinks(r._meta);
    if (Array.isArray(r.structuredContent?.modules)) {
      grants.clear();
      for (const m of r.structuredContent.modules as PresentedModule[]) {
        if (typeof r._meta?.attemptEvents === "string") grants.set(m.id, r._meta.attemptEvents);
      }
    }
    if (apply(r.structuredContent, r._meta?.rawText)) receivedResult = true;
  };
  connect().then(updateDiagramControls).catch(() => {
    if (!receivedResult) root.textContent = "Could not connect to the study activity.";
  });
}
