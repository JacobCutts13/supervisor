import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { database } from "./search.js";
import type { Store } from "./server.js";

export const feedbackInput = z.object({
  requestId: z.uuid().describe("Reuse this UUID with identical fields on retries."),
  comment: z.string().trim().min(1).max(5000),
  reason: z.enum(["BUG_REPORT", "FEATURE_REQUEST", "FRICTION"]),
  toolName: z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/).optional(),
  moduleId: z.uuid().optional(),
}).strict();

export async function createFeedback(userId: string, raw: unknown, store: Store) {
  const input = feedbackInput.parse(raw);
  const sql = database();
  return sql.begin(async tx => {
    // Serialize account submissions, including rate checks and concurrent retries.
    await tx`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
    const [existing] = await tx`select * from feedback where user_id=${userId} and request_id=${input.requestId}`;
    if (existing) {
      if (existing.comment !== input.comment || existing.reason !== input.reason ||
          existing.tool_name !== (input.toolName ?? null) || existing.module_id !== (input.moduleId ?? null))
        throw Error("Feedback request ID already used with different fields.");
      return { feedbackId: String(existing.id), status: "recorded", message: "Feedback saved for review. This receipt does not mean a GitHub issue was created." };
    }
    if (input.moduleId && !(await store.load()).session.modules?.batches.some(b => b.modules.some(m => m.id === input.moduleId)))
      throw Error("Module unavailable.");
    const [count] = await tx`select count(*)::int as total from feedback where user_id=${userId} and created_at > now() - interval '1 hour'`;
    if (count.total >= 10) throw Error("Feedback limit reached. Try again in an hour.");
    const id = randomUUID();
    await tx`insert into feedback(id,user_id,request_id,comment,reason,tool_name,module_id)
      values(${id},${userId},${input.requestId},${input.comment},${input.reason},${input.toolName ?? null},${input.moduleId ?? null})`;
    return { feedbackId: id, status: "recorded", message: "Feedback saved for review. This receipt does not mean a GitHub issue was created." };
  });
}

export function registerFeedbackTool(server: McpServer, store: Store, userId: string) {
  server.registerTool("create_feedback", {
    description: "Records explicit user feedback about Supervisor bugs, feature requests or friction for review. Exclude personal information, secrets, source content and transcripts. Returns a durable receipt; does not publish a GitHub issue.",
    inputSchema: feedbackInput,
    _meta: { ui: { visibility: ["model"] } },
    annotations: { title: "Record product feedback", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async input => {
    const receipt = await createFeedback(userId, input, store);
    return { structuredContent: receipt, content: [{ type: "text", text: JSON.stringify(receipt) }] };
  });
}
