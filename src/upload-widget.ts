import { uploadFile } from "./upload-file.js";
import { actionButton, setButtonLoading } from "./ui";
import type { App } from "@modelcontextprotocol/ext-apps";
import { moduleMessaging } from "./module-messaging";

export function mountUpload(app: App, root: HTMLElement, connect: () => Promise<void>) {
  const messaging = moduleMessaging(app);
  let uploadUrl = "";
  let sourceId = "";
  let busy = false;
  let ready = false;
  let notified = false;
  const card = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = "Drop a PDF here";
  const help = document.createElement("p");
  help.textContent = "Text-based PDF · Up to 16 MiB and 800 pages · No password";
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".pdf,application/pdf";
  input.hidden = true;
  const choose = actionButton("Choose PDF", "↑");
  choose.classList.add("primary");
  choose.disabled = true;
  choose.onclick = () => input.click();
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Checking upload…";
  root.replaceChildren(card);
  const details = document.createElement("div");
  details.append(heading, help);
  card.append(details, input, choose, status);
  const fallback = () => `Your source is saved. Continue in chat with the source ID above.`;
  async function saved(data: Record<string, unknown>, notify: boolean) {
    if (data.knowledgeSourceId !== sourceId || typeof data.title !== "string" || typeof data.pageCount !== "number")
      throw Error("Could not confirm the saved source. Retry with the same PDF.");
    ready = true;
    card.classList.add("saved");
    heading.textContent = data.title;
    choose.hidden = true;
    help.textContent = `${data.pageCount} ${data.pageCount === 1 ? "page" : "pages"} · Source ${sourceId}`;
    status.textContent = fallback();
    if (!notify || notified) return;
    notified = true;
    status.textContent = "Source saved. Requesting continuation in chat…";
    const sent = await messaging.sendMessage(`The PDF ${JSON.stringify(data.title)} is saved as knowledge source ${sourceId} (${data.pageCount} pages). Read this source with read_knowledge_source and use its passages and physical page references to generate grounded study modules.`);
    status.textContent = sent
      ? "Source saved. Request sent to chat. If it appears in the composer, press Send."
      : "Could not confirm delivery to chat. " + fallback();
  }
  async function upload(file?: File) {
    if (!file || busy || ready || choose.disabled) return;
    if (!file.size || file.size > 16 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".pdf")) {
      status.textContent = "Choose a non-empty PDF up to 16 MiB.";
      input.value = "";
      return;
    }
    busy = true;
    setButtonLoading(choose, true);
    choose.disabled = true;
    status.textContent = "Uploading and checking PDF…";
    try {
      const response = await uploadFile(uploadUrl, file);
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not confirm upload. Retry with the same PDF.");
      await saved(data, true);
    } catch (error) {
      status.textContent = (error instanceof Error ? error.message + " " : "") + "Choose a PDF to retry.";
    } finally {
      busy = false;
      setButtonLoading(choose, false);
      choose.disabled = false;
      input.value = "";
    }
  }
  input.onchange = () => void upload(input.files?.[0]);
  let dragDepth = 0;
  card.ondragenter = event => {
    if (choose.disabled || ready || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    dragDepth++;
    card.classList.add("dragging");
  };
  card.ondragleave = () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) card.classList.remove("dragging");
  };
  card.ondragover = event => event.preventDefault();
  card.ondrop = event => {
    event.preventDefault();
    dragDepth = 0;
    card.classList.remove("dragging");
    void upload(event.dataTransfer?.files[0]);
  };
  app.ontoolresult = async result => {
    if (uploadUrl) return;
    const data = result.structuredContent;
    if (typeof data?.uploadUrl !== "string" || typeof data.knowledgeSourceId !== "string") return;
    uploadUrl = data.uploadUrl;
    sourceId = data.knowledgeSourceId;
    try {
      const url = new URL(uploadUrl);
      url.searchParams.set("status", "1");
      const response = await fetch(url, { credentials: "omit" });
      const current = await response.json();
      if (!response.ok) throw Error(current.error || "Could not check this upload. Reopen it in chat.");
      if (current.pending === true) { status.textContent = ""; choose.disabled = false; }
      else await saved(current, false);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Reopen this upload in chat.";
    }
  };
  void connect().catch(() => { status.textContent = "Could not connect to chat. Use the browser upload link from the tool result."; });
}
