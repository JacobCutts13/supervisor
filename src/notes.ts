import { z } from "zod";
import { reconcile, lockEvents } from "./session-events.js";
import { database } from "./search.js";
import type { ModuleLibrary } from "./modules.js";

export const passage = z
  .object({
    moduleId: z.uuid(),
    field: z.enum([
      "text",
      "prompt",
      "rationale",
      "choice0",
      "choice1",
      "choice2",
      "choice3",
      "choice4",
      "choice5",
    ]).or(z.string().regex(/^(answer|feedback|followUp):[0-9a-f-]{36}$/)),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    quote: z.string().min(1).max(6000),
  })
  .strict();

export const message = z
  .object({
    id: z.uuid(),
    body: z.string().trim().min(1).max(6000),
    previousBody: z.string().max(6000).optional(),
  })
  .strict();
export type Passage = z.infer<typeof passage>;
export type NoteMessage = {
  id: string;
  author: "user" | "agent";
  seen?: boolean;
  body: string;
};
export type Note = Passage & {
  id: string;
  unread: boolean;
  messages: NoteMessage[];
};

export function validatePassage(anchor: Passage, library?: ModuleLibrary) {
  const module = library?.batches
    .flatMap((b) => b.modules)
    .find((m) => m.id === anchor.moduleId);
  let value: string | undefined;
  if (module?.type === "visualizer" && anchor.field === "text") value = module.content.description;
  if (module?.type === "text" && anchor.field === "text")
    value = module.content.rawText;
  if (module?.type === "freeText") {
    if (anchor.field === "prompt") value = module.content.prompt;
    const [field, attemptId] = anchor.field.split(":");
    const attempt = library?.attempts.find(a => a.moduleId === module.id && a.id === attemptId);
    if (field === "answer") value = attempt?.answer;
    if (field === "feedback") value = attempt?.assessment?.feedback;
    if (field === "followUp") value = attempt?.assessment?.followUp;
  }
  if (module?.type === "multipleChoice") {
    if (anchor.field === "prompt") value = module.content.prompt;
    if (anchor.field.startsWith("choice"))
      value = module.content.choices[Number(anchor.field.slice(6))];
    if (
      anchor.field === "rationale" &&
      library?.attempts.some((a) => a.moduleId === module.id)
    )
      value = module.content.rationale;
  }
  if (
    !value ||
    anchor.end > value.length ||
    value.slice(anchor.start, anchor.end) !== anchor.quote
  )
    throw Error("Passage unavailable.");
}

export async function loadNotes(userId: string, moduleIds: string[]) {
  return selectNotes(userId, moduleIds);
}

export async function readNote(userId: string, noteId: string) {
  const [note] = await selectNotes(userId, [], noteId);
  if (!note) throw Error("Note unavailable.");
  return note;
}

async function selectNotes(userId: string, moduleIds: string[], noteId?: string) {
  if (!noteId && !moduleIds.length) return [];
  const sql = database();
  return sql<Note[]>`
    select n.id, n.module_id as "moduleId", field, start_offset as start, end_offset as "end", quote,
      coalesce(bool_or(m.author = 'agent' and m.position > n.read_through and not m.seen), false) as unread,
      coalesce(json_agg(jsonb_build_object('id', m.id, 'author', m.author, 'body', m.body) || case when m.author='agent' then jsonb_build_object('seen', m.seen or m.position <= n.read_through) else '{}'::jsonb end
        order by m.position) filter (where m.id is not null), '[]') as messages
    from notes n left join note_messages m on n.user_id = m.user_id and n.id = m.note_id
    where n.user_id = ${userId} and ${noteId ? sql`n.id = ${noteId}` : sql`n.module_id in ${sql(moduleIds)}`}
    group by n.user_id, n.id order by start_offset, n.id`;
}

export async function writeNote(
  userId: string,
  noteId: string,
  author: NoteMessage["author"],
  anchor?: Passage,
  entry?: z.infer<typeof message>,
  observedReplyId?: string,
  library?: ModuleLibrary,
  eventCursor?: number,
) {
  const sql = database();
  const moduleId = await sql.begin(async (tx) => {
    if (anchor) {
      await tx`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([userId, anchor.moduleId, anchor.field])}, 0))`;
      const [overlap] = await tx`select id from notes where user_id=${userId}
        and module_id=${anchor.moduleId} and field=${anchor.field}
        and start_offset < ${anchor.end} and end_offset > ${anchor.start}
        and not exists (select 1 from notes where user_id=${userId} and id=${noteId})
        limit 1`;
      if (overlap) throw Error("This passage already has a note. Open its highlight to reply.");
      await tx`insert into notes (user_id,id,module_id,field,start_offset,end_offset,quote)
        values (${userId},${noteId},${anchor.moduleId},${anchor.field},${anchor.start},${anchor.end},${anchor.quote})
        on conflict do nothing`;
    }
    const [note] =
      await tx`select * from notes where user_id=${userId} and id=${noteId} for update`;
    if (!note) throw Error("Note unavailable.");
    if (
      anchor &&
      (anchor.moduleId !== note.module_id ||
        anchor.field !== note.field ||
        anchor.start !== note.start_offset ||
        anchor.end !== note.end_offset ||
        anchor.quote !== note.quote)
    )
      throw Error("Note ID already used for a different passage.");
    const batch = library?.batches.find(b => b.modules.some(m => m.id === note.module_id));
    const sessionId = batch?.sessionId;
    if (entry) {
      const [existing] = await tx`select author,body from note_messages
        where user_id=${userId} and note_id=${noteId} and id=${entry.id}`;
      if (sessionId && batch && library) {
        await lockEvents(tx, userId, sessionId);
        await reconcile(tx, userId, batch, library);
        if (author === "agent") {
          const [latest] = await tx`select position from session_events where user_id=${userId} and session_id=${sessionId}
            and payload->>'noteId'=${noteId} order by position desc limit 1`;
          if ((latest && eventCursor === undefined) || (eventCursor !== undefined && !existing && Number(latest?.position) !== eventCursor)) throw Error("Note has changed. Poll again.");
        }
      } else if (eventCursor !== undefined) throw Error("Note event unavailable.");
      if (!existing && entry.previousBody === undefined) {
        await tx`insert into note_messages(user_id,note_id,id,author,body)
          values (${userId},${noteId},${entry.id},${author},${entry.body})`;
      } else if (!existing || existing.author !== author) {
        throw Error("Message unavailable.");
      } else if (existing.body !== entry.body) {
        if (author !== "user" || entry.previousBody !== existing.body)
          throw Error("Message has changed. Reopen the note.");
        await tx`update note_messages set body=${entry.body} where user_id=${userId} and note_id=${noteId} and id=${entry.id}`;
      }
      if (sessionId && eventCursor !== undefined && author === "agent") {
        await tx`update session_events set handled=true where user_id=${userId} and session_id=${sessionId} and position=${eventCursor}`;
      }
      if (sessionId && author === "user" && existing?.body !== entry.body) {
        await tx`update session_events set handled=true where user_id=${userId} and session_id=${sessionId} and payload->>'noteId'=${noteId} and not handled`;
        const messages = await tx`select id,author,body from (
          select id,author,body,position from note_messages where user_id=${userId} and note_id=${noteId}
          order by position desc limit 12
        ) recent order by position`;
        const payload = { noteId, moduleId: note.module_id, field: note.field, start: note.start_offset, end: note.end_offset, quote: note.quote, message: { id: entry.id, body: entry.body }, messages };
        await tx`insert into session_events(user_id,session_id,payload) values(${userId},${sessionId},${JSON.stringify(payload)}::text::jsonb)`;
      }
    }
    if (observedReplyId) {
      const [reply] =
        await tx`select position from note_messages where user_id=${userId} and note_id=${noteId}
        and id=${observedReplyId} and author='agent'`;
      if (!reply) throw Error("Reply unavailable.");
      await tx`update note_messages set seen=true where user_id=${userId} and note_id=${noteId} and id=${observedReplyId}`;
    }
    return String(note.module_id);
  });
  return (await loadNotes(userId, [moduleId])).find((n) => n.id === noteId)!;
}

export function noteAccess(userId: string) {
  return {
    async save(
      input: {
        noteId: string;
        passage?: Passage;
        message?: z.infer<typeof message>;
        observedReplyId?: string;
      },
      library?: ModuleLibrary,
    ) {
      if (input.passage) validatePassage(input.passage, library);
      if (!input.passage && !input.message && !input.observedReplyId)
        throw Error("Choose a passage, message or reply.");
      return writeNote(
        userId,
        input.noteId,
        "user",
        input.passage,
        input.message,
        input.observedReplyId,
        library,
      );
    },
    async reply(noteId: string, entry: { id: string; body: string }, library?: ModuleLibrary, eventCursor?: number) {
      return writeNote(userId, noteId, "agent", undefined, entry, undefined, library, eventCursor);
    },
  };
}
