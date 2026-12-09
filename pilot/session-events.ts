import { setTimeout as delay } from "node:timers/promises";
import type postgres from "postgres";
import type { ModuleBatch, ModuleLibrary } from "./modules.js";
import { database } from "./search.js";

export async function lockEvents(tx: postgres.TransactionSql, userId: string, sessionId: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${userId + "/" + sessionId}, 0))`;
}

// Attempts commit in Blob. Reconcile from that durable source even after a process crash.
export async function readEvents(userId: string, batch: ModuleBatch, library: ModuleLibrary, cursor: number) {
  const sessionId = batch.sessionId!;
  return database().begin(async tx => {
    await lockEvents(tx, userId, sessionId);
    const [counts] = await tx`select count(*) filter (where event_key like 'attempt/%')::int as attempts,
      count(*) filter (where event_key like 'continue/%')::int as continued from session_events
      where user_id=${userId} and session_id=${sessionId}`;
    const modules = new Map(batch.modules.map(m => [m.id, m]));
    const events: { event_key: string; payload: object }[] = library.attempts.filter(a => modules.has(a.moduleId)).slice(counts.attempts).flatMap(attempt => {
      const module = modules.get(attempt.moduleId);
      if (!module) return [];
      return [{ event_key: "attempt/" + attempt.id, payload: { attempt, moduleId: module.id, type: module.type, ...(module.type === "freeText" && { question: module.content, knowledgeSourceRefs: module.knowledgeSourceRefs }) } }];
    });
    for (const moduleId of (batch.continuedModuleIds ?? []).slice(counts.continued)) {
      events.push({ event_key: "continue/" + moduleId, payload: { moduleId, continued: true } });
    }
    if (events.length) await tx`insert into session_events(user_id,session_id,event_key,payload)
      select ${userId},${sessionId},e.event_key,e.payload from jsonb_to_recordset(${JSON.stringify(events)}::text::jsonb) as e(event_key text,payload jsonb)
      where not exists (select 1 from session_events s where s.user_id=${userId} and s.session_id=${sessionId} and s.event_key=e.event_key)
      on conflict do nothing`;
    return pageEvents(tx, userId, sessionId, cursor);
  });
}

function pageEvents(sql: postgres.Sql | postgres.TransactionSql, userId: string, sessionId: string, cursor: number) {
  return sql`select position::float8 as cursor,request_id as "requestId",payload,handled from session_events
    where user_id=${userId} and session_id=${sessionId} and position>${cursor} order by position limit 16`;
}

const activeWaits = new Map<string, number>();

export async function pollEvents(userId: string, batch: ModuleBatch, library: ModuleLibrary, cursor: number, waitMs: number, signal: AbortSignal) {
  const active = activeWaits.get(userId) ?? 0;
  if (active >= 4) throw Error("Too many active polls. Retry after an existing wait ends.");
  activeWaits.set(userId, active + 1);
  try {
    const deadline = Date.now() + waitMs;
    let events = await readEvents(userId, batch, library, cursor);
    while (!events.length && Date.now() < deadline) {
      await delay(Math.min(2000, deadline - Date.now()), undefined, { signal });
      events = await pageEvents(database(), userId, batch.sessionId!, cursor);
    }
    return { events: Array.from(events), cursor: Number(events.at(-1)?.cursor ?? cursor) };
  } finally {
    const remaining = activeWaits.get(userId)! - 1;
    if (remaining) activeWaits.set(userId, remaining);
    else activeWaits.delete(userId);
  }
}
