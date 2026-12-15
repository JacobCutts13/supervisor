import type { IncomingMessage, ServerResponse } from "node:http";
import { verifyAttemptGrant } from "./attempt-links.js";
import { sessionStore } from "./session-store.js";
import { accountDeleted } from "./account.js";
// A bounded SSE connection delivers durable attempts, never module content or progression.
// Reconnect starts with a snapshot, so a missed notification cannot lose marking.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "GET") { res.writeHead(405).end(); return; }
  const grant = verifyAttemptGrant(new URL(req.url ?? "/", "http://localhost").searchParams.get("grant"), process.env.PILOT_KEY ?? "");
  if (!grant || await accountDeleted(grant.userId)) { res.writeHead(403).end(); return; }
  res.writeHead(200, { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
  res.write("retry: 2000\n\n");
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previous = "";
  const end = Date.now() + 45_000;
  await new Promise<void>(resolve => {
    const close = () => { closed = true; if (timer) clearTimeout(timer); res.end(); resolve(); };
    res.on("close", close);
    const read = async () => {
      if (closed) return;
      if (Date.now() >= Math.min(end, grant.expires)) { close(); return; }
      try {
        const { session } = await sessionStore(grant.userId).load();
        // Storage can resolve after expiry or erasure. Recheck before releasing data.
        if (closed || await accountDeleted(grant.userId) || Date.now() >= Math.min(end, grant.expires)) { close(); return; }
        const attempts = (session.modules?.attempts ?? []).filter(a => grant.moduleIds.includes(a.moduleId) && a.answer !== undefined);
        const payload = JSON.stringify({ attempts });
        if (!closed && payload !== previous) { res.write("data: " + payload + "\n\n"); previous = payload; }
      } catch { close(); return; }
      if (!closed) timer = setTimeout(() => { void read(); }, 1000);
    };
    void read();
  });
}
