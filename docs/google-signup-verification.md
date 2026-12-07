# Google signup configuration

## Production configuration — 2026-12-07

Repository baseline: `ff77374dfc89b13954d727a86c8f403a3c8a5876` (latest fetched main). No application code change or deployment was needed for this configuration.

- Google Cloud project: **Supervisor**, `supervisor-517008`, created under Jacob's personal Google account, with no organization. Existing unrelated projects were not modified.
- Google OAuth client: **Supervisor**, Web application, `743401127956-s7n24j9mja5khrvdl40s2ge92sa2r2m1.apps.googleusercontent.com`.
- Authorized JavaScript origin: `https://dev-sle7bj23g1ursqhg.us.auth0.com`.
- Authorized redirect URI: `https://dev-sle7bj23g1ursqhg.us.auth0.com/login/callback`.
- Consent app: Supervisor; External audience; publishing status **In production**. Homepage and privacy policy use the existing Supervisor Vercel site. Authorized domains are `auth0.com` and `supervisor-jacobcutts.vercel.app`. No logo or sensitive/restricted scopes were added.
- Auth0 connection: `con_V1fGFl7yTpRvwnay`, existing name `google-oauth2`. Added the dedicated client ID and secret and set `is_domain_connection: true`. Preserved `email: true`, `profile: true`, and `scope: ["email", "profile"]`.
- No password connection, clients, existing identities, learner records, or account-linking behavior was changed. After explicit approval, the existing Claude connector was disconnected and reconnected using the personal Google account.

## Evidence and limits

- Auth0 Management API readback confirmed the client secret is present, domain connection is true, and scopes match the pre-change snapshot. Secrets are excluded from this document.
- Google Cloud Audience page showed **In production** after publication.
- An initial hosted login request using Claude's actual external CIMD client ID (`https://claude.ai/oauth/mcp-oauth-client-metadata`), PKCE, and `study offline_access` showed **Continue with Google** alongside the email field. Following **Sign up** showed the same Google option on **Create Your Account**.
- Clicking **Continue with Google** reached Google’s account chooser. Its authorization URL used the dedicated Supervisor client ID. No account was selected and no consent was granted in this inspection.
- That request was manually constructed for UI inspection, not initiated by Claude. It is not evidence of successful Google authentication, callback completion, token exchange, or authenticated MCP access. Auth0's internal `tpc_...` ID is not the authorization request client ID for this CIMD client.
- `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://supervisor-jacobcutts.vercel.app/api/mcp` returned **401**, as expected for an unauthenticated request.
- After explicit approval, disconnected/reconnected the existing Claude connector. Auth0 initially reused the password alias session; added `login` to the existing Claude authorization request's `prompt=consent`, preserving its state, PKCE challenge, resource, scopes, and callback. The initial hosted screen showed Google. Selected the approved personal Google account, accepted Google's name/profile/email consent, then accepted Auth0's `study`/offline-access consent. Claude displayed **Connected to Supervisor-jacobcutts MCP.**
- Auth0 logs at 08:39:05Z recorded successful Google signup and login; at 08:39:06Z they recorded Claude's successful authorization-code exchange. The final connected identity is the verified Google identity for Jacob's personal Gmail address. An unverified password identity for the same email had been created separately at 08:22:19Z; it was preserved and not linked. The alias account was also preserved.
- In [the fresh Claude verification chat](https://claude.ai/chat/9eb5853b-0516-4736-a2ac-b8ed61c81858), `search_knowledge` with synthetic query `supervisor-google-signup-check-2026-12-07` reached Supervisor but failed twice with **Vercel Blob: Failed to fetch blob: 403 Forbidden**. No successful result count or successful tool completion is claimed.
- Production runtime logs correlate those calls around 08:39:36–44Z with deployment `dpl_DWzcXgaKtuvApVAXjPFy6Ak23TF6`. The logged application revision was not independently resolved to a git SHA.
- A direct storage control using the production Blob token reproduced the failure independently of Google: listing an absent synthetic prefix returned zero entries; private GET with and without cache returned 403; a synthetic PUT returned **BlobStoreSuspendedError: This store has been suspended**. Direct authenticated GET response body was **Your store is blocked**. The PUT failed before creating the synthetic blob. This is a provider suspension, not evidence of a missing-session bug.
- Remaining blocker: restore the existing production Blob store (`store_PwYfVip1gaC65RMN`) and retry the authenticated Claude tool. The CLI found no connected Blob store on `meeples/supervisor`; exact store lookup returned 404 under all three accessible teams. Browser access to the Vercel project requires reauthentication. No store replacement, migration, permission broadening, or error suppression was attempted.
- The repository push hook initially failed because dependencies were absent. After `npm ci` and browser installation, `npm test` passed (65 passed, 6 skipped, 0 failed); `npm run build` also passed. Password signup was preserved in configuration/UI, but a new password signup was not performed.

## Rollback

A private, local pre-change snapshot and rollback payload were saved under `/tmp/supervisor-google-oauth/` with restricted permissions. The connection previously had `is_domain_connection: false` and options containing only `email`, `profile`, and `scope` (no dedicated credentials).

To hide Google from third-party clients without affecting password signup, patch this connection with `{"is_domain_connection":false}`. To fully restore its prior options, save the following JSON as `rollback.json` and apply it using `auth0 api patch connections/con_V1fGFl7yTpRvwnay --data @rollback.json`, then read back and verify the provider credentials are removed. Do not delete the connection or users. Retain the new Google project/client until rollback is verified and no users depend on it; deleting the project is unnecessary for rollback.

```json
{
  "is_domain_connection": false,
  "options": {
    "email": true,
    "scope": [
      "email",
      "profile"
    ],
    "profile": true
  }
}
```

## References

- [Auth0: Add Google Login to Your App](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/google) — dedicated Google client credentials, origin/callback, consent configuration.
- [Auth0: Promote Connections to Domain Level](https://auth0.com/docs/authenticate/identity-providers/promote-connections-to-domain-level) — third-party applications require domain-level connections.
