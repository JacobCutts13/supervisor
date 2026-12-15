import { createHash, timingSafeEqual } from "node:crypto";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { noteAccess, readNote, passage, message, type Note } from "./notes.js";
import type { Store } from "./server.js";
import type { SourceAccess } from "./sources.js";

export function registerNoteTools(
  server: McpServer,
  store: Store,
  access: SourceAccess,
) {
  const notes = noteAccess(access.userId);
  function result(note: Note) {
    return {
      structuredContent: { note },
      content: [{ type: "text" as const, text: JSON.stringify({ note }) }],
    };
  }
  registerAppTool(
    server,
    "save_note",
    {
      title: "Save a note",
      description:
        "Saves a highlight, writes or edits your note message, or marks an observed reply as read. Supply only the note ID and widget key to read its current state.",
      annotations: {
        title: "Save a note",
        openWorldHint: false,
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ["app"] } },
      inputSchema: {
        noteId: z.uuid(),
        passage: passage.optional(),
        message: message.optional(),
        observedReplyId: z.uuid().optional(),
        widgetKey: z.string().regex(/^[0-9a-f]{64}$/),
      },
    },
    async ({ widgetKey, ...input }) => {
      if (
        !timingSafeEqual(
          Buffer.from(access.noteWidgetKey),
          Buffer.from(widgetKey),
        )
      )
        throw Error("Open the module to save a note.");
      if (!input.passage && !input.message && !input.observedReplyId)
        return result(await readNote(access.userId, input.noteId));
      return result(
        await notes.save(input, (await store.load()).session.modules),
      );
    },
  );
  registerAppTool(
    server,
    "reply_to_note",
    {
      title: "Reply to a note",
      description:
        "Adds an agent reply to a saved passage by note ID. Reuse the same message ID when retrying.",
      annotations: {
        title: "Reply to a note",
        openWorldHint: false,
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ["model"] } },
      inputSchema: {
        noteId: z.uuid(),
        eventCursor: z.number().int().positive().optional(),
        message: message.omit({ previousBody: true }),
      },
    },
    async ({ noteId, message, eventCursor }) => {
      // Replaying an event from a fresh host must address the same reply.
      if (eventCursor !== undefined) {
        const hex = createHash("sha256").update(noteId + "/" + eventCursor).digest("hex");
        message = { ...message, id: [hex.slice(0,8), hex.slice(8,12), "8" + hex.slice(13,16), "a" + hex.slice(17,20), hex.slice(20,32)].join("-") };
      }
      return result(await notes.reply(noteId, message, (await store.load()).session.modules, eventCursor));
    },
  );
}
