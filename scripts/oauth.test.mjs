import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

test("MCP OAuth discovery, PKCE exchange, refresh and learner ownership", async t => {
  const dir = await mkdtemp(join(process.cwd(), ".oauth-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await build({ entryPoints: ["pilot/auth.ts", "pilot/http.ts", "api/oauth-metadata.ts"],
    outdir: dir, bundle: true, packages: "external", platform: "node", format: "esm",
    plugins: [{ name: "synthetic-account-block", setup(build) {
      build.onResolve({ filter: /^@vercel\/blob$/ }, () => ({ path: "blob", namespace: "test" }));
      build.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: `
        export class BlobPreconditionFailedError extends Error {}
        export async function list({prefix}) {
          return { blobs: prefix === globalThis.blockedPath ? [{pathname:prefix}] : [] };
        }
        export function get() { throw Error("Unexpected storage read"); }
        export const issueSignedToken = () => { throw Error("Unexpected signing request"); };
        export const presignUrl = issueSignedToken;
        export function put() { throw Error("Unexpected storage write"); }
      ` }));
    } }],
  });
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const resource = origin + "/api/mcp";
  const metadataPath = "/.well-known/oauth-protected-resource/api/mcp";
  const key = "local-test-key";
  Object.assign(process.env, { SUPERVISOR_ORIGIN: origin, OAUTH_ISSUER: origin,
    OAUTH_JWKS_URL: origin + "/keys", OAUTH_SCOPE: "study", PILOT_KEY: key });
  const load = path => import(pathToFileURL(join(dir, path)));
  const { authenticateUser } = await load("pilot/auth.js");
  const { default: metadata } = await load("api/oauth-metadata.js");
  const { default: mcp } = await load("pilot/http.js");
  const sign = (sub, aud = resource, scope = "study", typ = "at+jwt") =>
    new SignJWT({ scope, client_id: "client" }).setSubject(sub).setIssuer(origin)
      .setAudience(aud).setIssuedAt().setExpirationTime("5m")
      .setProtectedHeader({ alg: "RS256", typ }).sign(privateKey);
  let redirect, verifier, tokens;
  const provider = {
    redirectUrl: origin + "/callback",
    clientMetadata: { redirect_uris: [origin + "/callback"], token_endpoint_auth_method: "none" },
    clientInformation: () => ({ client_id: "client", issuer: origin }),
    tokens: () => tokens, saveTokens: value => { tokens = value; },
    saveCodeVerifier: value => { verifier = value; }, codeVerifier: () => verifier,
    redirectToAuthorization: url => { redirect = url; },
  };
  let refreshed = false;
  server.on("request", async (req, res) => {
    if (req.url === metadataPath) return metadata(req, res);
    if (req.url === "/api/mcp") return mcp(req, res);
    let body;
    if (req.url === "/.well-known/oauth-authorization-server") {
      body = { issuer: origin, authorization_endpoint: origin + "/authorize",
        token_endpoint: origin + "/token", response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] };
    } else if (req.url === "/keys") {
      body = { keys: [await exportJWK(publicKey)] };
    } else if (req.url === "/token") {
      const params = new URLSearchParams(await new Response(req).text());
      if (params.get("grant_type") === "authorization_code") {
        assert.equal(params.get("code"), "approved-code");
        assert.equal(createHash("sha256").update(params.get("code_verifier")).digest("base64url"),
          redirect.searchParams.get("code_challenge"));
      } else {
        assert.equal(params.get("refresh_token"), "local-refresh");
        refreshed = true;
      }
      body = { access_token: await sign("learner-a"), refresh_token: "local-refresh", token_type: "Bearer" };
    } else return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  const challenge = await fetch(resource, { method: "POST" });
  assert.equal(challenge.status, 401);
  const metadataUrl = challenge.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1];
  const discovery = await fetch(metadataUrl).then(response => response.json());
  assert.equal(discovery.resource_name, "Supervisor");
  assert.equal(discovery.resource, resource);
  const options = { serverUrl: resource, resourceMetadataUrl: new URL(metadataUrl) };
  assert.equal(await auth(provider, options), "REDIRECT");
  assert.equal(redirect.searchParams.get("resource"), resource);
  assert.equal(redirect.searchParams.get("scope"), "study offline_access");
  assert.equal(await auth(provider, { ...options, authorizationCode: "approved-code" }), "AUTHORIZED");
  const authenticateToken = token => authenticateUser("Bearer " + token, key);
  const first = await authenticateToken(tokens.access_token);
  assert.equal(first, createHash("sha256").update(JSON.stringify([origin, "learner-a"])).digest("hex"));
  // An authenticated GET reaches the MCP method check before opening storage.
  assert.equal((await fetch(resource, { headers: { Authorization: "Bearer " + tokens.access_token } })).status, 405);
  assert.equal(await auth(provider, options), "AUTHORIZED");
  assert.ok(refreshed);
  assert.equal(await authenticateToken(tokens.access_token), first);
  globalThis.blockedPath = "deleted/" + first;
  const denied = await fetch(resource, { method: "POST", headers: { Authorization: "Bearer " + tokens.access_token } });
  assert.equal(denied.status, 401);
  const second = await authenticateToken(await sign("learner-b"));
  assert.ok(second);
  assert.notEqual(second, first);
  assert.equal(await authenticateToken(await sign("learner-a", origin)), undefined);
  assert.equal(await authenticateToken(await sign("learner-a", resource, "offline_access")), undefined);
  assert.equal(await authenticateToken(await sign("learner-a", resource, "study", "JWT")), undefined);
  const id = "a".repeat(32);
  const pilot = await authenticateToken(id + "." + createHmac("sha256", key).update(id).digest("hex"));
  assert.equal(pilot, createHash("sha256").update(id).digest("hex"));
  assert.notEqual(await authenticateToken(await sign(id)), pilot);
});
