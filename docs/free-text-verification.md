# Host-marked written attempts

Approved vocabulary: `freeText`, `answer_question`, `mark_attempt`.

The host receives the question, criteria, source references and saved attempts, assesses the learner, and calls `mark_attempt`. The server validates ownership, exact attempt identity and immutable marking, then persists the assessment using the existing conditional Blob write. It runs no inference. First attempts are independent; subsequent attempts retain their predecessor and are assisted. Submission does not advance the module. A follow-up stays in the same card; Continue becomes available after a marking without a follow-up.

## Transport decision

The inspected MCP Apps SDK supports tool-result notifications, optional sampling, context updates and messaging. No cross-tool routing capability was established. Supervisor's existing HTTP adapter is stateless JSON. This implementation does not rely on cross-tool forwarding or sampling.

A signed, 30-minute, module-scoped URL is delivered in app-only metadata. An SSE endpoint sends only those modules' persisted written attempts. It reads durable storage every second, closes each connection after 45 seconds, and the browser reconnects with a fresh snapshot. Thus disconnects do not lose persisted markings. Incoming assessments match exact attempt IDs and cannot overwrite an existing marking. New attempts must extend the known predecessor chain. No module-fetch tool or progression read is added. The original iframe consumes the stream and retains its composer DOM across renders.

This is a polling-backed event stream, not instantaneous push. Persistence-to-delivery includes up to a polling interval plus storage/network latency. Receipt-to-render and submit acknowledgement need separate performance measurement. No p95 result or near-instant host-model claim is made.

## Evidence

- `scripts/free-text.test.mjs`: actual MCP tools with isolated stores; original whitespace/injection-like answer preserved, retries, conflicting submissions/markings, conditional-write conflicts, learner isolation and assisted follow-up.
- `scripts/attempt-events.test.mjs`: real HTTP/SSE handler with storage boundary fixture; rejects invalid signatures, filters module scope, reconnects to recover a marking persisted while disconnected.
- `scripts/free-text-ui.test.mjs`: real built widget and AppBridge, with transport/model fixtures. Four width/theme cases cover labelled multiline composer, Enter newline, modifier Enter submit, IME/repeat guards, stable loading button width, no submission-only progression, duplicate feedback, and draft/focus retention.
- Existing shared-control comparison tests use independent actual support-app captures. Written composer now uses the same shared textarea CSS rather than note-specific selectors.

Real Claude web setup on 2026-12-04 created synthetic source `2e320c5f-d496-5146-ad30-868d4e6767c7` and summary `46bdff71-cf44-4eeb-9e03-19dcab027077` in chat `cc45aa0e-a584-4afc-a257-06af79416e65`. This was setup only, before implementation. It does not prove marking, streaming, or Desktop behavior.

## Remaining acceptance before merge

Deploy after independent review and prove actual Claude web and Desktop separately: signup/auth, freeText module, answer, explicit Send if staged, host mark_attempt, feedback in original iframe, follow-up, finish. Exercise two subjects with partial/confident misconception/unusual correct/injection answers. Measure cold/warm sample counts and p95 acknowledgement, receipt-render, persistence and host latency separately.

Long-lived cards show a disconnected notice when the stream fails. “Reconnect feedback” replays the exact last answer idempotently through the authenticated app tool to obtain a fresh scoped grant after expiry. Automatic grant renewal is not implemented. Production streaming/proxy behavior and account-deletion during an open stream need acceptance. No production deployment has been performed for this branch.

Latest local validation: `npm test` passed 65 tests, zero failures, six database-dependent skips. `npm run build` passed. After the final race fix retaining a marking received before the save response, all four written-composer UI cases passed again. No production, native-host, cold/warm or p95 measurements are included in those counts.
