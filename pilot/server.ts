import { createHash } from "node:crypto";
import { tutoringInstructions } from "./tutoring.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  registerAppTool,
  registerAppResource,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { view, type Session } from "./state.js";
import {
  registerModuleTools,
  answerModule,
  moduleAnswer,
} from "./modules.js";
import { registerSourceTools, type SourceAccess } from "./sources.js";
import { registerFeedbackTool } from "./feedback.js";
import { registerNoteTools } from "./note-tools.js";
export type Store = {
  unchanged?: (etag: string) => Promise<boolean>;
  load: () => Promise<{ session: Session; etag?: string }>;
  save: (s: Session, etag?: string) => Promise<void>;
};
export function createServer(
  store: Store,
  html: string,
  access?: SourceAccess,
) {
  const server = new McpServer({ name: "Supervisor", title: "Supervisor", version: "0.1.0" }, { instructions: tutoringInstructions });
  const uri = "ui://supervisor/study.html";
  const meta = { ui: { resourceUri: uri } };
  if (access && process.env.DATABASE_URL) {
    registerNoteTools(server, store, access);
    registerFeedbackTool(server, store, access.userId);
  }
  const modulesHtml = html.replace("<main ", '<main data-modules="true" ');
  const digest = createHash("sha256").update(modulesHtml).digest("hex");
  const modulesUri = `ui://supervisor/modules-${digest}.html`;
  registerModuleTools(server, store, modulesUri, access);
  if (access) {
    const uploadHtml = html.replace("<main ", '<main data-upload="true" ');
    const uploadDigest = createHash("sha256").update(uploadHtml).digest("hex");
    const uploadUri = `ui://supervisor/upload_knowledge_source-${uploadDigest}.html`;
    registerSourceTools(server, access, store, uploadUri);
    for (const resourceUri of [uploadUri, "ui://supervisor/upload_knowledge_source.html"]) {
      registerAppResource(server, resourceUri === uploadUri ? "Upload a knowledge source" : "Legacy upload", resourceUri, {}, async () => ({
        contents: [{
          uri: resourceUri,
          mimeType: RESOURCE_MIME_TYPE,
          text: uploadHtml,
          _meta: { ui: { csp: { connectDomains: [new URL(access.origin).origin] } } },
        }],
      }));
    }
  }
  // Existing chats can still request the original unversioned resource.
  for (const resourceUri of [modulesUri, "ui://supervisor/modules.html"]) {
    registerAppResource(server, resourceUri === modulesUri ? "Modules" : "Legacy modules", resourceUri, {}, async () => ({
      contents: [{
        uri: resourceUri,
        ...(access?.origin && { _meta: { ui: { csp: { resourceDomains: [new URL(access.origin).origin], connectDomains: [new URL(access.origin).origin] } } } }),
        mimeType: RESOURCE_MIME_TYPE,
        text: modulesHtml,
      }],
    }));
  }
  const result = (session: Session) => {
    const snapshot = view(session);
    return {
      structuredContent: snapshot,
      content: [{ type: "text" as const, text: JSON.stringify(snapshot) }],
    };
  };
  const legacyAnswer = z
    .object({
      sessionId: z.string().length(64),
      step: z.number().int().nonnegative(),
      choice: z.number().int().nonnegative(),
    })
    .strict();
  registerAppTool(
    server,
    "answer_question",
    {
      title: "Save an answer",
      annotations: { openWorldHint: false, title: "Save an answer", idempotentHint: true, readOnlyHint: false, destructiveHint: true },
      description:
        "Records text module completion or a multipleChoice/freeText answer and returns the saved attempt. The host marks saved written answers with mark_attempt.",
      inputSchema: {
        ...legacyAnswer.partial().shape,
        ...moduleAnswer.partial().shape,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async (input) => {
      if (input.moduleId !== undefined)
        return answerModule(store, access, moduleAnswer.parse(input));
      const { sessionId, step, choice } = legacyAnswer.parse(input);
      const { session, etag } = await store.load();
      const current = view(session);
      if (sessionId !== current.sessionId)
        throw Error("The chapter changed. Resume before answering.");
      if (step < current.step && session.answers[step] === choice)
        return result(session);
      if (
        current.complete ||
        step !== current.step ||
        choice >= current.options.length
      )
        throw Error("Answer no longer applies. Resume to see saved progress.");
      const next = { ...session, answers: [...session.answers, choice] };
      await store.save(next, etag);
      return result(next);
    },
  );
  registerAppResource(server, "Study room", uri, {}, async () => ({
    contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
  }));
  return server;
}
