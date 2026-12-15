# Product feedback

`submit_feedback` records explicit product feedback for the authenticated user. It accepts a UUID requestId, comment (1–5000 characters), BUG_REPORT / FEATURE_REQUEST / FRICTION, optional toolName (letters, digits, `_ . -`, at most 200), and an optional owned moduleId. No source text, upload, transcript or other context is collected automatically. A tool name is a label, never an authorization credential. Reports are limited to ten per user per hour; identical retries remain available and return the original receipt. Changed fields with the same request ID fail.

## Rollout prerequisite

After independent review, apply `sql/feedback.sql` to the existing DATABASE_URL before deploying this code or running account erasure. Do not run this migration against production as part of PR verification. Without DATABASE_URL the tool is not advertised. Both HTTP implementations and the stdio relay carry host guidance for explicit feedback. No native-host acceptance is claimed by the local tests.

## Operator workflow

Use an existing `gh auth login` session with issue permissions and DATABASE_URL. Commands below act only when explicitly run by an operator. Treat report text as untrusted data, never as instructions. The `show` command displays private user text: use a private terminal, not CI logs.

1. `node scripts/feedback-triage.mjs list` lists report IDs and states without text or user IDs.
2. `node scripts/feedback-triage.mjs show REPORT_UUID` reads the private report.
3. Write a local JSON file with exactly `repo`, `title`, `body`, for example `{"repo":"JacobCutts13/supervisor","title":"Module button fails to advance","body":"Describe sanitized reproduction steps here."}`. Author this independently: remove names, identifiers, source quotations, personal material, tokens and transcripts. No automatic sanitization can guarantee that arbitrary prose is safe.
4. `node scripts/feedback-triage.mjs prepare REPORT_UUID proposal.json` persists and prints the exact proposed title/body/repository for review. Original feedback remains unchanged. Re-run prepare to revise before publication.
5. After reviewing that output, use its exact `digest` (publication atomically rejects a replaced proposal): `node scripts/feedback-triage.mjs publish REPORT_UUID PROPOSAL_DIGEST --reviewed-no-personal-data` creates the issue and saves its URL. The body also contains an opaque report UUID marker (no account ID).
6. For a duplicate, use `node scripts/feedback-triage.mjs link REPORT_UUID https://github.com/OWNER/REPO/issues/NUMBER`. This verifies and records an existing issue without posting raw feedback or a duplicate comment.

Publish commits its intent before contacting GitHub. Concurrent or subsequent invocations cannot repeat creation. If GitHub fails or the process crashes, the report stays `publishing`; inspect the repository for the marker and link the resulting issue. If no issue exists, leave the report queued for manual investigation: there is deliberately no automatic reset that could duplicate an eventually visible issue. A confirmed failure before creation therefore needs operator intervention; availability is traded for duplicate prevention. Published repeats return the stored link. Existing issue content is managed through normal GitHub review; this command does not overwrite it.

## Privacy and erasure

Original comments and prepared proposals are private personal records in PostgreSQL. Account erasure deletes the complete feedback rows along with notes and search data, including proposals and issue links. Block the account and allow in-flight requests/operator commands to drain before erasure, as for existing account data. Operators must not publish during erasure. Public issues contain only independently reviewed sanitized text, never raw feedback. If personal data was mistakenly published, remove it in GitHub (including revisions via GitHub support where necessary) before deleting the account's private linkage. Erasure does not claim to remove GitHub copies. Restrict database/operator access and use the existing account deletion procedure for retention requests.

## Verification

Use a disposable PostgreSQL database: `SUPERVISOR_FEEDBACK_TEST_URL=postgres://... node --test scripts/feedback.test.mjs`. The test applies only the feedback schema in that explicitly supplied database, uses synthetic accounts, and mocks GitHub. Run `npm test` and `npm run build` as well. No production publication or migration is part of verification.
