import { deriveUserId } from "./user-id.js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";

export const origin = new URL(process.env.SUPERVISOR_ORIGIN ??
  (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
    ? "https://" + process.env.VERCEL_URL
    : "https://supervisor-jacobcutts.vercel.app")).origin;
const issuer = process.env.OAUTH_ISSUER;
const jwks = process.env.OAUTH_JWKS_URL;
const scope = process.env.OAUTH_SCOPE;
const keys = jwks ? createRemoteJWKSet(new URL(jwks)) : undefined;
export const metadata = issuer && keys && scope ? {
  resource: origin + "/api/mcp",
  resource_name: "Supervisor",
  authorization_servers: [issuer],
  scopes_supported: [scope, "offline_access"],
  bearer_methods_supported: ["header"],
} : undefined;

export const challenge = metadata
  ? 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource/api/mcp"'
  : "Bearer";

export async function authenticateUser(header: string | undefined, key: string) {
  const bearer = header?.match(/^Bearer (\S+)$/i)?.[1];
  if (!bearer) return;
  const pilot = bearer.match(/^([a-f0-9]{32})\.([a-f0-9]{64})$/i);
  if (pilot) {
    if (timingSafeEqual(createHmac("sha256", key).update(pilot[1]).digest(),
      Buffer.from(pilot[2], "hex"))) {
      return deriveUserId(pilot[1]);
    }
    return;
  }
  if (!metadata || !keys || !scope) return;
  try {
    const { payload } = await jwtVerify(bearer, keys, {
      issuer, audience: metadata.resource, typ: "at+jwt", algorithms: ["RS256"],
      requiredClaims: ["exp", "sub", "iat", "client_id"],
    });
    if (typeof payload.sub !== "string" || !payload.sub ||
        typeof payload.scope !== "string" || !payload.scope.split(" ").includes(scope)) return;
    return deriveUserId(payload.sub, issuer);
  } catch (error) {
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) return;
    throw error;
  }
}
