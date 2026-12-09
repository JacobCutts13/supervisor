import { setTimeout as delay } from "node:timers/promises";
import type postgres from "postgres";
import type { ModuleBatch, ModuleLibrary } from "./modules.js";
import { database } from "./search.js";

export async function lockEvents(tx: postgres.TransactionSql, userId: string, sessionId: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${userId + "/" + sessionId}, 0))`;
}

// Batches predating the action log retain their persisted attempt and continue order.
export function actionOrder(batch: ModuleBatch, library: ModuleLibrary): string[] {
  if (batch.actions) return batch.actions;
  const ids = new Set(batch.modules.map(m => m.id));
  return [
    ...library.attempts.filter(a => ids.has(a.moduleId)).map(a => "attempt/" + a.id),
    ...(batch.continuedModuleIds ?? []).map(id => "continue/" + id),
    ...library.attempts.filter(a => ids.has(a.moduleId) && a.assessment).map(a => "mark/" + a.id),
  ];
}

// The caller holds the session lock. A high-water mark on journal rows lets a
// delayed Blob snapshot safely arrive after a newer writer has already reconciled.
export async function reconcile(tx: postgres.TransactionSql, userId: string, batch: ModuleBatch, library: ModuleLibrary) {
  const sessionId = batch.sessionId!;
  const actions = actionOrder(batch, library);
  const [row] = await tx`select coalesce(max(action_index),0) as applied from session_events
    where user_id=${userId} and session_id=${sessionId}`;
  if (row.applied >= actions.length) return;
  const modules = new Map(batch.modules.map(m => [m.id, m]));
  const attempts = new Map(library.attempts.map(a => [a.id, a]));
  for (let index = row.applied; index < actions.length; index++) {
    const key = actions[index];
    const [kind, id] = key.split("/");
    const position = index + 1;
    if (kind === "appended") {
      await tx`update session_events set handled=true, action_index=${position}
        where user_id=${userId} and session_id=${sessionId} and event_key=${"append/" + id}`;
      continue;
    }
    const attempt = attempts.get(id);
    if (kind === "mark") {
      if (!attempt?.assessment) throw Error("Saved assessment unavailable.");
      await tx`update session_events set handled=true, action_index=${position},
        payload=jsonb_set(payload,'{attempt,assessment}',${JSON.stringify(attempt.assessment)}::text::jsonb)
        where user_id=${userId} and session_id=${sessionId} and event_key=${"attempt/" + id}`;
      if (attempt.appendRequestId) {
        const payload = { append: true, moduleId: attempt.moduleId, attemptId: id, answer: attempt.answer, assessment: attempt.assessment };
        await tx`insert into session_events(user_id,session_id,event_key,request_id,payload,action_index)
          values(${userId},${sessionId},${"append/" + attempt.appendRequestId},${attempt.appendRequestId},${JSON.stringify(payload)}::text::jsonb,${position}) on conflict do nothing`;
      }
      continue;
    }
    const module = attempt && modules.get(attempt.moduleId);
    const payload = kind === "continue" ? { moduleId: id, continued: true } :
      { attempt, moduleId: module?.id, type: module?.type, ...(module?.type === "freeText" && { question: module.content, knowledgeSourceRefs: module.knowledgeSourceRefs }) };
    await tx`insert into session_events(user_id,session_id,event_key,payload,action_index)
      values(${userId},${sessionId},${key},${JSON.stringify(payload)}::text::jsonb,${position})
      on conflict (user_id,session_id,event_key) do update set action_index=excluded.action_index`;
  }
}

export async function syncEvents(userId: string, batch: ModuleBatch, library: ModuleLibrary) {
  return database().begin(async tx => {
    await lockEvents(tx, userId, batch.sessionId!);
    await reconcile(tx, userId, batch, library);
  });
}

function pageEvents(sql: postgres.Sql | postgres.TransactionSql, userId: string, sessionId: string, cursor: number) {
  return sql`select position::float8 as cursor,request_id as "requestId",payload,handled from session_events
    where user_id=${userId} and session_id=${sessionId} and position>${cursor} order by position limit 16`;
}

const activeWaits = new Map<string, number>();

export async function pollEvents(userId: string, sessionId: string, cursor: number, waitMs: number, signal: AbortSignal, prepare: () => Promise<void>) {
  const active = activeWaits.get(userId) ?? 0;
  if (active >= 4) throw Error("Too many active polls. Retry after an existing wait ends.");
  activeWaits.set(userId, active + 1);
  try {
    const deadline = Date.now() + waitMs;
    await prepare();
    const sql = database();
    const outstanding = await sql`select request_id as "requestId",payload from session_events
      where user_id=${userId} and session_id=${sessionId} and position<=${cursor}
        and not handled and event_key like 'append/%' order by position limit 16`;
    let events = await pageEvents(sql, userId, sessionId, cursor);
    while (!outstanding.length && !events.length && Date.now() < deadline) {
      await delay(Math.min(2000, deadline - Date.now()), undefined, { signal });
      events = await pageEvents(database(), userId, sessionId, cursor);
    }
    const pendingAppends = [...outstanding, ...events.filter(event => event.payload.append && !event.handled)]
      .map(event => ({sessionId, requestId: event.requestId, attemptId: event.payload.attemptId, answer: event.payload.answer, assessment: event.payload.assessment}));
    return { ...(pendingAppends.length && { pendingAppends, instructions: "These adaptive additions were requested and saved when their attempts were marked. The existing lesson modules preceded this request. Create a new, distinct module adapted to the saved answer now with create_modules, using the exact sessionId and requestId. Copying an existing question does not fulfill the request. Then resume polling. An append adds a module to this lesson; the learner can continue working on the open module." }), events: Array.from(events), cursor: Number(events.at(-1)?.cursor ?? cursor) };
  } finally {
    const remaining = activeWaits.get(userId)! - 1;
    if (remaining) activeWaits.set(userId, remaining);
    else activeWaits.delete(userId);
  }
}
