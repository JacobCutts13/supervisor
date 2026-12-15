# Supervisor MCP

## Connect from Claude for browser uploads

The remote connector is for learners with a Supervisor account on the configured authorization provider. Add a custom connector in Claude using `https://supervisor-study.vercel.app/api/mcp`, set the connector name to **Supervisor**, select Connect, and sign in to your learner account. Enable Supervisor in your conversation.

Ask “Teach me from a PDF.” Follow the private upload link with a text-based PDF of up to 16 MiB and 800 pages. Then ask “Summarize the chapter and cite the pages.” Ask for a practice question, answer in the activity, and open its source reference. In a fresh conversation with the same account, ask “Show my saved modules and my last answer.”

To send an attachment directly from chat, install Supervisor from its published directory listing once available. Claude requires the listing, an approved upload host, and file transfers enabled for the test account. See [Claude’s file-transfer requirements](https://claude.com/docs/connectors/building/files.md).

## Current release

The PDF and module workflow is described in [MVP.md](MVP.md). In a fresh chat ask Supervisor for a PDF upload. Use a text-based chapter up to 16 MiB and 800 pages. Upload and evidence links expire after 30 minutes and grant access to whoever holds the link. Return to the same chat after uploading. Claude reads the source and creates a summary, questions, or both. In a later chat ask to show your saved modules and recent answers. If an existing desktop installation only lists the old chapter tools, restart Claude Desktop to refresh discovery.

In a skill-capable host, Supervisor advertises `study` at `skill://study/SKILL.md`. Ask for a lesson from a topic or selected source. The current section opens with a concise reading or diagram and queues the checks that follow. Submitted written reasoning determines whether the tutor continues to the next section or probes a gap.

Run `npm test` for credential-free MCP behavior checks. After building, run `npm run test:mvp` for the deployed PDF, module, and browser flow and `npm run test:mcp` for the tool removal checks and packaged relay. The deployed checks require Chrome and the matching signing key and use synthetic learners.

## Earlier chapter records

The chapter quiz creator and sample fallback are retired. create_modules displays its complete new batch. Earlier modules cannot be browsed or resumed. Earlier chapter decks and answers remain stored unchanged; they are not converted into modules because they lack uploaded-source references. Old answer requests remain compatible. No learner records are deleted by this change.

## Installation and test credentials

Build with `npm ci && npm run build` (Node 22.12+ and zip). Download [the Claude Desktop extension](https://supervisor-study.vercel.app/supervisor.mcpb), open it in Claude Desktop, and enter your personal Supervisor token in its sensitive setting. The online relay targets the production Supervisor endpoint. Keep tokens out of conversations and issues.

For a separate deployment, connect a private Blob store to Vercel, set PILOT_KEY to a random signing key and change the relay endpoint. On the organizer's machine, keep that key in a private ignored file named .invite-signing-key and run `node scripts/issue-token.mjs .invite-learner-name`. A token grants access to one session. Rotating the signing key revokes all tokens. These instructions apply to manually issued Supervisor tokens signed with PILOT_KEY.

## End-to-end tests

Run `npm run test:mcp` against the deployed MCP endpoint using the matching local signing key and installed Chrome. It creates fresh synthetic learner records in the private store. `npm run test:pilot` remains a backwards-compatible alias.

| Scenario                                | Pass condition                                                                                                                                                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication and isolation | Anonymous calls fail; another credential has an empty module library. |
| Desktop distribution | Packaged relay discovers module tools and rejects removed browsing tools. |
| Module interactions | Run test:mvp for source upload, saved answers and same-ID mutation replay. |
| Native host | Verify separately in Claude; SDK harness results do not establish host transfer approval. |

## Original pilot release gates

On the learner’s own phone, time installation through first answer. In another chat, ask to continue, verify the same follow-up, then try a second chapter. The pilot deliberately supports a single saved session, so the second chapter currently needs a fresh credential. Check the native share/upload path, expired or revoked credentials, host tool consent, text-only fallback and accessible focus/reading order before wider distribution. Test ChatGPT separately after adding account linking compatible with its connector flow. No feedback or study data is shared between the web-room invitation and an MCP token.

## Verified in Claude Desktop

On December 1, 2026, the installed Supervisor extension supplied a private upload link in a real Claude conversation. A synthetic calendar PDF uploaded through that link. Claude read page 1 and displayed a summary and a multiple-choice question in one activity. Selecting the January distractor showed feedback. In a fresh chat, Claude recalled that exact choice and displayed a different question about where the leap day falls.

The deployed automated test also verifies byte-for-byte original retrieval, page numbering after a blank page, a lost response after a saved answer, and isolation between two learners. A trial with a learner using their own material is still pending.

## Search saved knowledge

Set `DATABASE_URL` to a private PostgreSQL database reachable from the MCP function. Apply the search schema before enabling search. Use credentials restricted to the pilot database and follow the provider’s TLS configuration. Original PDFs stay in private Blob storage. PostgreSQL holds extracted passages and titles. Upload, module creation and completion continue to use their existing stores.

Before deploying session polling, apply `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/notes.sql`. This creates the per-learner session event journal. The runtime needs SELECT, INSERT and UPDATE on `session_events` and usage on its identity sequence. The erasure role needs DELETE. Existing module batches and attempts stay in Blob. Session cards use PostgreSQL for live tutor events. With PostgreSQL disabled, cards retain the legacy chat handoff.

For a rolling upgrade on PostgreSQL 15+, apply `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/search-knowledge.sql` using the schema owner. This adds an automatically updatable, security-invoker view over the existing table. If runtime and erasure roles differ from the schema owner, grant each its required view privileges (SELECT/INSERT/DELETE for search, SELECT/DELETE for erasure) in the same transaction as view creation. Retain each role’s existing underlying table privileges. Roll application and operator scripts normally. Older revisions keep using the physical column. New revisions resolve the view once per operation and use the existing table when the view has yet to be created. On a fresh database, install the schema before enabling search.

To roll back, redeploy the previous application and scripts. Leave the view in place while requests finish and for future redeployments. If removing it, wait until all callers using it have retired. Both versions issue the same signed source-link wire format and use the same digest and storage paths. No record rewrite or maintenance window is required.

For local verification, start PostgreSQL, run `npx playwright-core install chromium --only-shell` (used to make synthetic PDFs), then run:

```sh
createdb supervisor_search_test
export SUPERVISOR_SEARCH_TEST_URL=postgresql:///supervisor_search_test
psql "$SUPERVISOR_SEARCH_TEST_URL" -v ON_ERROR_STOP=1 -f sql/search-knowledge.sql -f sql/notes.sql
npm ci
npm test
```

On search, the server lists the authenticated learner’s published manifests and indexes missing PDFs, including those uploaded before deployment. Each immutable source publishes all its chunks in one transaction. A failed source is reported in `unavailableSourceIds` and retried on the next search. To rebuild one source, delete its derived rows through document_chunk_by_user by user_id and source_id and search again. Saved module refs address the original PDF and physical page. The server advertises search only when DATABASE_URL is configured. If Blob listing fails, search returns previously indexed results with `sourceListingUnavailable: true`. Reapply the schema when upgrading an older chunk index. The next successful source read replaces its legacy chunks with normalized page offsets.

English PostgreSQL full-text search groups up to three passages per source with a total limit of 30 passages. Use short topic keywords. Modules match by visible summary, prompt or choices, or by a matching cited passage. The pilot keeps modules in the learner’s session and has no archive operation. Plain’s indexed-document schema likewise retains a knowledge-source ID on derived records. This pilot uses its existing immutable Blob source ID and avoids moving sessions or attempts.

### Local retrieval evidence

The integration test uses synthetic material, Chrome PDF generation, the pilot PDF extractor, an in-memory source store and MCP client, and real PostgreSQL. The source is titled “Week Four”. A title-filter-then-read baseline found two pages for “Week Four” and zero for “cannulas”. Indexed search for “cannulas” found the exact passage “Cannulas appear in the equipment inventory.” on page 2. It returned the module matching both text and citation once, the citation-only module once, and omitted the module citing page 1. “layout” matched the third module by its own text. “astronomy” and the second learner’s “cannulas” query returned no results. The test also repeats indexing after a failed source read and rebuilds indexed rows while preserving saved module IDs and refs.

The local PostgreSQL integration also searches 11 newly indexed five-page synthetic PDFs. One local run took 83 ms cold and 9 ms warm, with in-memory PDF storage and the extractor already loaded. Cold requests list manifests, then fetch, extract and commit missing files sequentially. Remote Blob and database latency, larger chapters and runtime startup add to that cost. A request can exceed its serverless deadline before returning results. Completed source transactions survive a retry. The three-per-source and 30-total caps apply to displayed passages. Module lookup considers matching chunks on all cited pages, so its memory use grows with the matching cited material.

Production PostgreSQL provisioning, schema application, credentials, live private Blob listing, and hosted end-to-end search remain deployment checks.

### Learner OAuth for the hosted connector

Supervisor acts as the OAuth protected resource. Configure an HTTPS authorization server that manages learner accounts, sign-in, consent, authorization codes with S256 PKCE, and refresh tokens. The directory supports a pre-registered confidential Claude client (the `oauth_anthropic_creds` option). Register its exact redirect URI `https://claude.ai/api/mcp/auth_callback` and supply its credentials through the directory developer portal when submitting. Claude Code requires separate client registration and loopback redirect support. Provider setup and a live Claude connection are deployment prerequisites. See [Anthropic's authentication requirements](https://claude.com/docs/connectors/building/authentication.md).

Set these Vercel variables together, alongside the existing private Blob credentials and `PILOT_KEY`:

- `SUPERVISOR_ORIGIN` is the public HTTPS origin. The OAuth resource and required audience are that origin plus `/api/mcp`.
- `OAUTH_ISSUER` is the exact authorization server issuer, including its trailing slash if present. The provider must publish OAuth or OpenID discovery metadata and accept the MCP resource indicator during authorization and token exchange.
- `OAUTH_JWKS_URL` is the provider's trusted HTTPS public signing key endpoint.
- `OAUTH_SCOPE` is one provider-defined delegated permission for this resource. Grant it only to signed-in learners. Disable machine grants for this audience. Configure RS256 signed JWT access tokens with type `at+jwt`, the exact audience, stable non-reassigned learner `sub`, `client_id`, `iat`, `exp`, and a space-delimited `scope` claim. Advertise `offline_access` for refresh if your provider requires it.

An unauthenticated MCP request returns a 401 pointing Claude to the protected resource metadata. Supervisor uses the verified issuer and subject to select private sessions and files. Keep the issuer and subject mapping stable across deployments. Pilot invite holders retain access to their original data with the same bearer. Signing in with OAuth creates a separate learner identity, including for someone who already has a pilot invite. No migration or account linking runs.

Run `npm test` for the local SDK authorization-code and refresh test. For hosted acceptance, use the URL-only flow below with two synthetic learners. Save a private source under one, check the other learner’s library, and reconnect the first to confirm persistence. Local OAuth tests do not prove the hosted signup or email-delivery flow.

#### Provision the dedicated Auth0 tenant

1. The account owner must review the terms shown during signup before provisioning can continue. In the dedicated Free tenant, enable **Resource Parameter Compatibility Profile** under Settings → Advanced. Claude sends the MCP URL as `resource`. This setting lets Auth0 select the API by that identifier. [Auth0 MCP audience configuration](https://support.auth0.com/center/s/article/mcp-audience-error-with-auth0)
2. Register an API with identifier `https://supervisor-study.vercel.app/api/mcp`, permission `study`, RS256 signing, **Allow Offline Access**, and the **RFC 9068** access token profile (`rfc9068_profile`). This profile supplies the verifier’s `client_id` claim. Leave machine-to-machine grants disabled for this API. [Auth0 access token profiles](https://auth0.com/docs/secure/tokens/access-tokens/access-token-profiles)
3. Register Claude as a Regular Web Application with the exact hosted callback above. Enable the learner login connection, Authorization Code and Refresh Token grants, and configure confidential client authentication to match Claude. Keep the client secret in the host’s credential store.
4. In Vercel Production, set `SUPERVISOR_ORIGIN=https://supervisor-study.vercel.app`, `OAUTH_SCOPE=study`, and copy `issuer` and `jwks_uri` from the tenant’s HTTPS OpenID discovery document to `OAUTH_ISSUER` and `OAUTH_JWKS_URL`. Redeploy. Check that the unauthenticated MCP challenge links to metadata containing the exact resource and issuer. During hosted acceptance, request `study offline_access`, confirm refresh works, reopen learner A’s saved source after reconnecting, and verify learner B cannot access it.


#### Connect from Claude web or Desktop

In Claude, open Plugins → Add → Add custom connector and enter
`https://supervisor-study.vercel.app/api/mcp`. Review the connector name Claude suggests and set it to **Supervisor** before adding it. Continue and connect, leaving
advanced OAuth credentials empty. At the Supervisor sign-in page, choose **Continue with Google**, sign in with your password, or choose **Sign up**
to create a password account. Password signup requires an emailed verification code. Approve
Claude’s access and return to Claude. Use the same sign-in method and account when
reconnecting to retain your sources and modules. For password accounts, use the hosted forgotten-password
flow to recover access; do not ask an operator to create your account.

Public signup, emailed OTP, consent, Claude tool calls and source persistence
after reconnect were verified on December 4 as described below. A fresh URL-only
installation remains a separate acceptance check. If Claude says the URL is
already installed, use the existing connector. Do not remove a personal connector
just to test a new installation. Keep the existing connector to preserve its registration and sign-in. Claude documents removal and re-addition as its supported way to change a saved custom connector name. [Claude custom connector settings](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) Old connectors with manually supplied credentials
can retain those credentials; a clean installation is needed to test CIMD.

#### Moving to the Supervisor study URL

Register the new resource URL and its learner grants in the same Auth0 tenant before setting the new production origin. The issuer and learner subject determine account identity, so use the same sign-in method and account when adding the new connector. Verify sign-in and persisted work at the new URL before removing the old Vercel domain. Desktop extension users need the bundle downloaded from the new URL.

#### Production configuration and evidence — December 4, 2026

The existing tenant `dev-sle7bj23g1ursqhg.us.auth0.com` uses Auth0’s supported
CIMD implementation. No proxy authorization server or fabricated discovery
metadata was added. Configuration mutations applied for issue #42:

- Enabled `client_id_metadata_document_supported` and
  `client_id_metadata_document_dynamic_registration_supported` in tenant settings.
  Open RFC 7591 DCR was not enabled.
- Created default grant `cgr_YEUrCeuryhum3Q2a` with
  `default_for: third_party_clients`, `subject_type: user`, the exact MCP audience,
  `scope: [study]`, and `allow_all_scopes: false`. No machine grant was created.
- Enabled identifier-first Universal Login. On the existing
  `Username-Password-Authentication` connection, retained all existing options,
  explicitly enabled signup, and configured the email attribute as required and
  unique, with email as an identifier and OTP verification during signup.
  Password authentication remains enabled. No users were updated or migrated.
- Set the tenant friendly name to the existing product name, Supervisor.

Preserved the issuer, subject mapping, signing algorithm, audience, refresh
configuration, API consent setting, and existing confidential client
`tpc_45zdWeoDpdddiPNXmZcGLB`. Its per-client user grant
`cgr_lg9Bb8XULI27H37Q` remains intact and takes precedence over the default grant.
Its callback remains exactly `https://claude.ai/api/mcp/auth_callback`.

Observed on production:

- Auth0 discovery advertises CIMD, token endpoint authentication method `none`,
  and S256 PKCE. The protected resource still uses the existing Auth0 issuer.
- A direct authorization probe using Claude’s actual published metadata at
  `https://claude.ai/oauth/mcp-oauth-client-metadata`, the exact Claude callback,
  `study offline_access`, the MCP resource and S256 opened **Log in to Supervisor
  to continue to Claude**. **Sign up** opened **Create Your Account**. Auth0
  resolved the document into a strict third-party client. This probe did not
  exchange a code and is not evidence of a completed Claude connection.
- The signed-in Claude account rejected a new URL-only installation with
  **You already have a connector with this URL. Use that one instead.** Existing
  Supervisor and Supervisor acceptance connections were left untouched.
- The directory submission is **In review**, not live. Its full editor shows
  authentication always required, Anthropic-held client credentials, the expected
  client ID and **Secret saved** for the exact production URL. No submission was
  edited or external message sent. Directory installation cannot yet be accepted.
- Auth0 `GET /api/v2/emails/provider` returns 404, **There is not a configured
  email provider**. Configure a production email provider before claiming reliable
  verification/reset delivery. No provider credential was available in this task.

Remaining acceptance requires a clean Claude installation without saved client
credentials. Exercise password reset and expired-code recovery, deny consent then
retry, verify token refresh separately from reconnect, and verify source/note
isolation between two synthetic users. Do not mark email verified
through the Management API to substitute for this acceptance. Existing personal
accounts are not test fixtures.

#### Reviewer instructions

Provide a dedicated synthetic Supervisor user through the private channel the
review team requests. Application credentials already held by Anthropic are
separate from this user’s login. Never use a personal account or put credentials
in this document, an issue, or a screenshot. The December 4 test did not provision a reviewer account.

Use this reproducible first-session prompt after connecting:

> Save this text as a knowledge source titled “Synthetic calendar”: “A leap year
> has 366 days. The extra day is February 29.” Create a summary and a practice
> question from it, citing the saved source.

Confirm `create_knowledge_source` and `create_modules` succeed. In the returned
activity, continue from the summary to the question and submit an answer. In a
fresh chat after reconnecting with the same login, search for “February” with
`search_knowledge` and use `read_knowledge_source` to verify the saved text.
To practice again, create a new question citing that source. Earlier activities
cannot be resumed. With a second synthetic login, repeat the search and try to
read the first learner’s source by ID. Verify that neither reveals their data.
The directory editor’s
captured tool list predates `create_knowledge_source`; refresh the reviewer copy
after confirming the production deployment includes it.

References: [Auth0 CIMD](https://auth0.com/blog/registering-mcp-clients-with-cimd-in-auth0/),
[default delegated grants](https://auth0.com/blog/developers-guide-api-access-policies-auth0/),
[signup verification](https://support.auth0.com/center/s/article/Verify-email-address-before-signup-completes),
and [Claude authentication](https://claude.com/docs/connectors/building/authentication.md).


#### Hosted acceptance follow-up — December 4, 2026

With explicit permission to use a dedicated email alias and read its verification
message, public signup completed without Management API user creation or an
`email_verified` override:

1. Opened Auth0 authorization using Claude’s published CIMD, S256, exact callback,
   MCP resource and `study offline_access`; chose signup and entered the authorized
   alias. Auth0 showed **Verify Your Identity**.
2. The verification email arrived from `no-reply@auth0user.net`. Entering its real
   code advanced to password setup. A generated password was stored privately
   outside the repository. Gmail marked the message suspicious; this delivery
   success does not establish production email readiness.
3. Password submission reached consent identifying the alias and requesting only
   Study and offline access. A read-only check confirmed `email_verified: true`
   and the original database connection, with creation time
   `2026-12-04T16:45:11.707Z`.
4. Reconnected the existing **Supervisor** custom connector. Its saved confidential
   client displayed consent; accepting returned to Claude with **Connected to
   Supervisor**. No application credentials were entered during this test, but
   this was an existing configured client, not a fresh CIMD installation.
5. A real Claude conversation called `create_knowledge_source` and `create_modules`.
   Source `24590a28-3aff-5c6c-aea9-83f3b6709308` contains the synthetic calendar
   text. Summary `f958556f-c255-4290-b6fe-9f9af4da49e0` and question
   `9e855928-ef67-49f2-b772-10ca77345064` were created citing it.
6. Disconnected and reconnected again, accepted consent as the same alias, then
   called `read_knowledge_source`. It returned the same source title and exact
   text. This verifies source persistence across reconnect, not automatic token
   refresh. Reopening the saved question through Claude was not completed: the
   host denied the UI-tool access attempt. No question attempt is claimed.

At the end of the December 4 test, the **Supervisor** connector used the test
alias. On December 7, the existing connector successfully reconnected through
Google. The subsequent authenticated search failed because the production Blob
store was suspended. Restore storage and repeat the tool check before recording
a successful Google-backed search. See the [Google signup verification](docs/google-signup-verification.md).

For the PR70 recovery update, reapply `sql/notes.sql` before switching application versions. It adds the indexed `action_index` checkpoint to an existing journal. Drain older writers before enabling the new version so every new answer, continue, mark and requested append uses the same Blob action order. Historical batches retain their recorded events and cursors. Earlier snapshots that lack action order can recover attempts and continues only in the order available from their separate arrays.

Marking saves feedback for the submitted answer. Continue is available once the answer is saved. To add explicitly requested practice, call `create_modules` with the sessionId and a fresh requestId. Journaled note replies require the matching event cursor. Legacy notes with no journal entry still accept the original reply form.

A warm worker retains ETags and module IDs for up to 256 learner/session pairs. With an unchanged Blob, the original card and a host that already reconciled that version each make a conditional origin read. An unchanged card still reads its session notes from PostgreSQL to detect new replies. Cold workers and changed lessons reload the learner Blob. An active long poll reads PostgreSQL at most every two seconds during its wait.
