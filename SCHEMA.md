# Supervisor MVP schema proposal

The framework lets a learner’s agent teach from material on any subject. Knowledge sources, modules, and attempts are shared across subjects.

One learner owns each source and module. One source identifies one immutable uploaded file or captured URL. The reader opens that saved copy. The current pilot stores its session in Blob. This proposal describes the later PostgreSQL library model. The first release uses private Blob storage for sources, modules, and attempts and defers indexing.

| PostgreSQL table | Columns | Purpose |
|---|---|---|
| knowledge_source | id UUID PK, user_id TEXT, title TEXT, object_key TEXT, origin_url TEXT nullable | List a learner’s library, open its private original, and retain the URL for a web import. |
| document_chunk | source_id UUID FK, position INT, text TEXT, anchor JSONB | Search extracted text and open the result in the reader. Primary key (source_id, position) also supports reading adjacent chunks in order. |
| module | id UUID PK, user_id TEXT, type TEXT, content JSONB, knowledge_source_refs JSONB nullable, archived_at TIMESTAMPTZ nullable | Store each piece of content and select the learner’s active modules. |
| attempt | id UUID PK, module_id UUID FK, response JSONB, attempted_at TIMESTAMPTZ | Record each deliberate try and retrieve recent attempts for adaptation. The client reuses the ID on network retries. |

Fields are required unless marked nullable. Private object storage holds original bytes and their media type. The authenticated learner identity supplies user_id. Scope every read and write to that identity, check both owners when attaching a source, and reject attempts against another learner’s module. Attempt ownership follows the module for this private-library MVP.

## Content contracts

| module.type | content | accepted response |
|---|---|---|
| text | Exactly one of `{ rawText: string }` or `{ knowledgeSourceId: string }` | none |
| multipleChoice | { prompt: string, choices: string[], correctIndices: number[], rationale: string } | { choiceIndices: number[] } |

Generated source-based modules need at least one reference. The write operation validates type-specific payloads, at least two choices, and zero-based indices within bounds. These are the two launch types. Notes and flashcards are deferred.

An anchor is a typed value owned by the reader. A PDF anchor has type pdf, a one-based page, and optional page-relative rectangles normalized to the unrotated page. An article anchor has type article, a stable block ID in the saved copy, and an optional text range in that block. A snippet is quoted text. A diagram needs only its anchor. A whole-source reference needs only its source ID. Chunks carry reader anchors too, so rechunking cannot invalidate module refs. Use a PostgreSQL full-text index over chunk text for the first search implementation.

## Rules that keep the schema small

- Knowledge source deletion is outside the MVP. Decide what happens to related chunks, modules, and attempts when deletion is introduced.

- Create a new source for a revised upload or fresh web capture. Reindexing keeps the source ID. One document per source makes a separate indexed-document table redundant for now.
- Edit a note’s text in place. Freeze practice content and refs before showing it. Regeneration creates a new module. Archiving excludes a module from future practice and preserves its attempts.
- Validate and record attempts against the immutable module. Identical retries return the saved attempt. Reusing its ID with different input is a conflict. Derive correctness from the fixed choices and key. Order attempts by time for review and generation.
- Generate follow-ups from attempts, their modules and source refs. Defer concept IDs, mastery scores, and generation lineage until a feature needs them.
- Keep the existing session persistence for durable deck order and attempts while introducing the library. These four tables alone do not encode an unanswered, already-issued next question. If replacing the session store becomes a requirement, persist that assignment before presenting it.

## Library queries

Store module refs as an ordered JSON array of { knowledgeSourceId, anchor?, snippet? }. Use SQL NULL for a standalone module without source refs. For modules from one source, filter by learner and JSONB containment on knowledge_source_refs with an array containing just that source ID. A GIN index using jsonb_path_ops supports this query. Include archived modules only when requested. Validate source existence and ownership on write. A dedicated ref table with a foreign key and an index on (source_id, module_id) becomes useful if refs need database-enforced integrity or independent queries at scale.

The proposed `search_knowledge` tool searches source titles, chunk text and the learner-facing text of active modules. Group chunk hits by source and return the best snippets and anchors. Also retrieve modules whose refs overlap a matching passage. A shared textbook alone is weak evidence of relevance. Return modules by ID once, alongside their refs. The agent can expand a sparse keyword query with related terms and use recent attempts to choose among relevant practice modules.

For URL imports, save the fetched PDF or a sanitized article snapshot and reader assets in private storage. Index the saved copy and keep origin_url for reopening the live original.

## Highlights and notes on modules

Apply `sql/notes.sql` after the existing search schema and before deploying the notes-enabled server. The migration is additive and can be reapplied. Rolling the application back leaves saved notes in place. Continue using the notes-aware erasure command for blocked accounts after rollback. Existing modules acquire annotations on demand.

A note belongs to an authenticated user and a module. Its field, start and end offsets (UTF-16, end exclusive), and exact quote identify a rendered passage. A bare highlight has zero messages. The first user comment and every subsequent message live in `note_messages`. Writes lock the owning note before assigning message order. Opening an exchange advances its read cursor to the observed agent message. Account erasure removes the user's notes and cascades to their messages.

## Explicit module progression

Each Blob module batch stores continued module IDs. The app-only answer_question records one attempt per completion: summaries omit selected answers; questions supply choiceIndices. The widget key is sent only in metadata and mutation arguments. Stable attempt IDs make lost-response retries idempotent, and concurrent saves retry against the store revision. Existing records remain unchanged.

The first successful final Continue returns a metadata-only request to ask the host for more modules. A replay does not return that request. An uncertain host delivery or lost final-save response falls back to explicit chat continuation, avoiding automatic duplicate messages. Batches predating this field derive visibility through their last saved answer without altering attempts.

Note offsets remain UTF-16 offsets in the immutable original field, not the rendered Markdown. Formatting is rendered from a parsed tree with source positions; text-node mapping preserves old anchors and disambiguates repeated phrases. No note migration or reference mapping is introduced.

Product feedback uses `sql/feedback.sql`. Apply it before deploying the feedback tool or updated account erasure. Reports retain original private text separately from reviewed publication proposals. See [FEEDBACK.md](FEEDBACK.md) for rollout and triage.

Multiple-choice answer arrays are nonempty, unique, in range and canonicalized in ascending order. Grading requires exact set equality; partial selections do not earn correctness. `correctIndices` is withheld from model-visible content before an attempt; widgets receive grading metadata privately. Stored-session conversion and rollback are documented in [array answer rollout](docs/array-answer-rollout.md).

### Written attempts

`freeText` modules contain `prompt`, `criteria` and the same knowledge source references as other modules. `answer_question` accepts an exact `answer` string with stable `attemptId` and, for follow-ups, `previousAttemptId`. Stored attempts retain the original answer, predecessor, timestamp and server-derived `assisted` flag. The first attempt is independent; subsequent attempts are assisted.

The model-only `mark_attempt` tool accepts `moduleId`, `attemptId` and an assessment with `outcome` (`correct`, `partial`, `incorrect`, `unassessable`), `feedback`, optional `followUp` and `explanation`. Identical marking retries are idempotent; conflicting markings and unmarked stale attempts are rejected. Marking is immutable. The server does not grade text. Completion requires the latest marked attempt, no pending follow-up, and the app's completion capability.

Notes can anchor `prompt`, or immutable `answer:<attemptId>`, `feedback:<attemptId>` and `followUp:<attemptId>` fields. Validation resolves the attempt within the owned module before comparing the exact quoted span.

App-only result metadata may contain a signed `attemptEvents` URL scoped to at most 12 module IDs for 30 minutes. The endpoint delivers only written attempts for that learner and scope, with a durable snapshot on reconnect. It does not return module content or advance progression.
