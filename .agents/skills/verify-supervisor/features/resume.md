# Continue or resume a lesson

Start a lesson with `create_modules`. Give each deliberate creation a fresh requestId and retry with the same arguments. Append with its sessionId. Reopen with `show_session` to recover the module order, saved answers, reveal position and notes. A learner can continue after submitting a written answer while the tutor assesses it.

An active tutor calls `poll_session_events` from cursor zero, processes each event, then advances to the returned cursor. Replay includes the saved message and recent thread, or the answer and question criteria. Mark with the exact attempt ID and reply with the note ID and event cursor. A visible session card checks for changes every six seconds. Host polling stops after five consecutive empty waits. A later host turn can replay work saved during that pause.

## Repeat the checks

Apply `sql/search-knowledge.sql`, `sql/notes.sql` and `sql/feedback.sql` to a disposable PostgreSQL database. Set `SUPERVISOR_SEARCH_TEST_URL` and `SUPERVISOR_FEEDBACK_TEST_URL` to its URL. Run `npm ci`, `npm test` and `npm run build`. The session cases in `scripts/pilot-local.test.mjs` exercise MCP retry, access isolation, replay, stale edits and an original card in Chromium. The card test submits by keyboard, continues before feedback, receives an append and mark while typing, and receives a reply in an open note with a draft.

With Claude Code installed and signed in, run `node scripts/session-host-qa.mjs` from the project root with the disposable search test URL set. It starts an isolated local MCP server with an in-memory lesson and PostgreSQL notes and events. A single tutoring request starts the host. A synthetic learner saves an answer and a passage note after 25 seconds. The transcript records host calls, result status, expired waits and append size. The CLI does not render the card. For Claude Desktop acceptance, connect the candidate build in a test profile, make the same tutoring request, submit through the card and leave chat untouched. Verify the mark, note reply and new module in the original card.
