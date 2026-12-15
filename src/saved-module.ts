import type { PresentedModule } from "./modules.js";

// Both Blob sessions and host-cached tool results can contain the previous reader shape.
export function readSavedModule(value: unknown): unknown {
  if (value && typeof value === "object" && "type" in value && value.type === "summary" &&
      "content" in value && value.content && typeof value.content === "object" &&
      "text" in value.content && typeof value.content.text === "string") {
    return { ...value, type: "text", content: { rawText: value.content.text } };
  }
  return value;
}

export function referenceSavedText(module: PresentedModule) {
  if (module.type === "text") {
    return { ...module, content: module.content.knowledgeSourceId ? { knowledgeSourceId: module.content.knowledgeSourceId, ...(module.content.anchor && { anchor: module.content.anchor }) } : {} };
  }
  return module;
}
