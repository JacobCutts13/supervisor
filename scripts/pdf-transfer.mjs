import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const endpoint = new URL(process.env.SUPERVISOR_URL);
assert.ok(endpoint.protocol === "https:" ||
  (endpoint.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)),
  "Use HTTPS or a loopback HTTP endpoint");
const tokenA = process.env.SUPERVISOR_TOKEN;
const other = process.env.SUPERVISOR_OTHER_TOKEN;
assert.ok(tokenA && other && tokenA !== other, "Provide two distinct synthetic learner tokens");
const revision = "2026-07-28";
const files = "io.modelcontextprotocol/files";
const capabilities = { extensions: { [files]: { upload: {} } } };
const bytes = readFileSync(new URL("./fixtures/library.pdf", import.meta.url));
const sha = data => createHash("sha256").update(data).digest("base64url");
const digest = { algorithm: "sha-256", value: sha(bytes) };
const file = { id: randomUUID(), name: "Library.pdf", size: bytes.length, mimeType: "application/pdf", digest };

async function rpc(method, params = {}, token = tokenA, caps = {}) {
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error",
    headers: {
      Authorization: "Bearer " + token, "Content-Type": "application/json",
      Accept: "application/json, text/event-stream", "MCP-Protocol-Version": revision,
      "Mcp-Method": method, ...(params.name && { "Mcp-Name": params.name }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: randomUUID(), method, params: { ...params, _meta: {
      "io.modelcontextprotocol/protocolVersion": revision,
      "io.modelcontextprotocol/clientInfo": { name: "supervisor-test", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": caps,
    } } }),
  });
  return { status: response.status, ...await response.json() };
}

function result(reply, step) {
  assert.equal(reply.status, 200, step + " HTTP status (RPC " + reply.error?.code + ")");
  assert.ok(reply.result && !reply.result.isError, step);
  return reply.result;
}

const discovery = result(await rpc("server/discover"), "server/discover");
assert.ok(discovery.supportedVersions.includes(revision));
assert.deepEqual(discovery.capabilities.extensions[files].upload, {});
const tools = result(await rpc("tools/list"), "tools/list").tools;
const matches = tools.flatMap(tool => Object.entries(tool.inputSchema.properties ?? {})
  .filter(([, schema]) => (schema.anyOf ?? [schema]).some(option => option["x-mcp-file"]?.accept?.includes("application/pdf")))
  .map(([arg]) => ({ name: tool.name, arg })));
assert.equal(matches.length, 1, "Exactly one PDF transfer tool in unqualified discovery");
const [{ name, arg }] = matches;
const transfer = (input, requestState, token = tokenA, caps = capabilities) =>
  rpc("tools/call", { name, arguments: { [arg]: input }, requestState }, token, caps);
const call = (name, args, token) => rpc("tools/call", { name, arguments: args }, token);
const missing = await transfer(file, undefined, tokenA, {});
assert.equal(missing.status, 400);
assert.equal(missing.error.code, -32021);
assert.deepEqual(missing.error.data.requiredCapabilities.extensions[files].upload, {});

async function begin(input) {
  const r = result(await transfer(input), "request upload");
  assert.equal(r.resultType, "upload_required");
  assert.ok(typeof r.requestState === "string" && r.requestState.length > 0);
  assert.equal(r.uploads.length, 1);
  assert.equal(r.uploads[0].fileId, input.id);
  return r;
}

async function upload(target, body) {
  const url = new URL(target.url);
  assert.ok(url.origin === endpoint.origin, "Expected Supervisor's own upload host");
  assert.ok(["omit", "include"].includes(target.credentials));
  const headers = new Headers(target.headers);
  assert.ok(!headers.has("authorization") && !headers.has("cookie"));
  if (target.credentials === "include") headers.set("Authorization", "Bearer " + tokenA);
  return fetch(url, { method: target.method ?? "PUT", redirect: "manual", headers, body });
}

for (const metadata of [{ digest: { ...digest, value: sha("different bytes") } }, { size: bytes.length + 1 }]) {
  const invalidFile = { ...file, id: randomUUID(), ...metadata };
  const invalid = await begin(invalidFile);
  const rejected = await upload(invalid.uploads[0], bytes);
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /differs from the declared file/i);
  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = await transfer(invalidFile, invalid.requestState);
    assert.equal(retry.result?.isError, true);
    assert.equal(retry.result.structuredContent?.knowledgeSourceId, undefined);
  }
}

const pending = await begin(file);
assert.equal((await upload(pending.uploads[0], bytes)).ok, true);
assert.equal((await transfer(file, pending.requestState, other)).error?.code, -32602);
assert.equal((await transfer({ ...file, name: "Different.pdf" }, pending.requestState)).error?.code, -32602);
const finish = async () => result(await transfer(file, pending.requestState), "finish upload").structuredContent;
const { knowledgeSourceId } = await finish();
assert.ok(knowledgeSourceId);
assert.equal((await finish()).knowledgeSourceId, knowledgeSourceId);
const fact = "Loan books circulate.";
const source = result(await call("read_knowledge_source", { knowledgeSourceId }), "read source");
assert.ok(source.structuredContent.pages[0].text.includes(fact));
assert.equal((await call("read_knowledge_source", { knowledgeSourceId }, other)).result?.isError, true);
const ref = { knowledgeSourceId, anchor: { type: "pdf", page: 1 }, snippet: fact };
const lesson = { type: "text", content: { rawText: fact }, knowledgeSourceRefs: [ref] };
const created = result(await call("create_modules", { modules: [lesson] }), "create module");
const id = created.structuredContent.modules[0].id;
const evidence = new URL(created._meta.evidenceUrls[id][0]);
assert.equal(evidence.hash, "#page=1");
const original = await fetch(evidence, { redirect: "error" });
assert.equal(original.status, 200);
assert.equal(sha(Buffer.from(await original.arrayBuffer())), digest.value);
console.log("PASS simulated host transfer, replay, isolation, module and original SHA-256", digest.value);

if (process.env.SUPERVISOR_EXPIRY_WAIT_MS) {
  const wait = Number(process.env.SUPERVISOR_EXPIRY_WAIT_MS);
  assert.ok(Number.isSafeInteger(wait) && wait > 0 && wait <= 2147483647);
  const expired = await begin({ ...file, id: randomUUID() });
  await delay(wait);
  const response = await upload(expired.uploads[0], bytes);
  assert.ok(response.status >= 400 && response.status < 500, "Expired target must reject bytes");
  console.log("PASS expired upload target");
} else console.log("SKIP expired target (set SUPERVISOR_EXPIRY_WAIT_MS above target lifetime)");
