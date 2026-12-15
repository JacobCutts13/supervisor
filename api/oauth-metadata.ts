import type { IncomingMessage, ServerResponse } from "node:http";
import { metadata } from "../src/auth.js";

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (!metadata) return res.writeHead(404).end();
  if (req.method !== "GET") return res.writeHead(405, { Allow: "GET" }).end();
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(metadata));
}
