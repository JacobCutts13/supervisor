# Create modules and answer a question

## How to get to it (user POV)

Ask for study modules. A new batch reveals its first module only. Choose **Continue** after a text module. Choice questions show their explanation immediately. Continue reveals the next module. Submitting a written answer reveals the next available module once its save is confirmed. Already-loaded cards reveal locally while ordered writes save progress in the background. Failed saves retain visible cards and expose an explicit retry. Earlier cards retain their feedback, sources and notes. Reopen study in a fresh chat to restore the reveal position and saved feedback.

Written answers show “Write your answer…” inside the empty field. Screen readers identify the field as “Your answer” while typing.

For a session card the active tutor can append modules while the learner works. A cached legacy card still uses host messaging when it reaches the end. Reopening and retrying an uncertain save never automatically resend a host message. There is no fixed question count or teaching policy.

## Driving it with the harness

Run `npm test` with Chromium installed. With disposable PostgreSQL, apply `sql/search-knowledge.sql` and `sql/notes.sql`, then set `SUPERVISOR_SEARCH_TEST_URL` for the full run. Browser tests drive text module → lost Continue response → retry → incorrect answer → lost answer response → same-ID retry → host result delivery → next question → explicit final Continue. Assert one reveal, no duplicate attempt, one host message, retained sources and earlier feedback. Server tests force concurrent writes and verify both grades survive, text module and question attempts persist independently.

The full-article test opens a saved Unicode Markdown article, selects the second occurrence near the end, clicks Save, and checks the exact raw offsets and note in a fresh MCP session. The PDF test reads six physical pages in order. The response-size test measures twelve inline articles and checks both model-visible response fields. The widget reads the full text from result metadata.

The theme test exercises 360/640 px, keyboard radio changes and Enter submission, live host themes, OS fallback and long choices. The progression test uses reduced motion. Note tests exercise mouse selection, keyboard selection across emphasis, pre-existing raw-text offsets on the second repeated phrase, overlapping notes, fresh MCP sessions, replies and ownership against PostgreSQL.

Markdown supports headings, paragraphs, emphasis, strong text, lists, blockquotes and HTTP(S) links. HTML is displayed as text; executable URLs are not linked. Unsupported constructs remain literal source text. Note offsets and quotes always refer to original Markdown, including formatting crossed by a selection. A note entirely on hidden formatting remains accessible via a separate button.

## Host and integration acceptance

In an ongoing study lesson, verify that the current reading or diagram comes before its queued checks. Continue shows the first check. On the original card, a written submission gets feedback before the widget reveals the next activity. At the end of a section, verify that a completed tail cannot append a group past an unfinished predecessor. Replay leaves saved order intact. Verify that partial reasoning gets one targeted probe and that the preceding feedback leaves its answer open. After a worked example, the transfer prompt must leave a new inference for the learner. An optional recognition check reveals its own answer on submission.

For the study skill, run `node --test scripts/native-upload.test.mjs scripts/tutoring.test.mjs`. The local HTTP test checks discovery, the manifest against the served UTF-8 bytes, invalid requests, and widget reads on both protocol paths. In an eligible interactive host, invoke the connector's `study` skill on a synthetic topic or selected source. Record native discovery and loading separately from the HTTP result.

Run `npm run test:mvp` and `npm run test:pilot` only with the matching ignored `.invite-signing-key`; the deployed revision must match before calling their results evidence for a branch. Native Claude acceptance must separately verify host scrolling/resizing and upload-to-first-module. Never seed a personal learner account for verification.

PR24 owns the upload app and its single finalized-source handoff. This renderer consumes the resulting `create_modules` response directly without another upload or practice action. PR27 owns citation UI: attach `citations(...)` as a sibling after `div.markdown` for a text module or after the prompt heading for a question, outside note-bound content. Do not force the text module block to `display:inline`. Preserve `knowledgeSourceRefs` and the evidence metadata maps unchanged.

## Resume compatibility

create_modules delivers the whole batch, grading metadata, notes and citations. The widget initializes and progresses locally without reads. Both former browsing tools are absent and reject calls. Existing chapter and module records remain stored unchanged.

## Module source citations

At the end of the text module or question prompt, click, tap, Enter or Space on a numbered source marker to open its preview. Hover and focus alone never open it. Tab reaches **Open original** and **Close**; Escape closes and returns focus. The preview shows the document title, physical page and up to 1,200 characters taken directly from that stored PDF page. A validated stored snippet locates the excerpt when present; module prose is never used as evidence. Blank excerpts and inaccessible sources have explicit unavailable states. Original-link failures stay in the preview. Multiple references, including references to the same page, remain separate markers.

`npm test` covers owned PDF provenance, duplicate-page references, stale foreign source IDs, deleted sources, widget-only signed links, keyboard focus/Tab/Escape, hover/focus nonactivation versus explicit previews, touch targets, 360/640 px, host theme changes, resized host frames, missing excerpts and failed link opening. With disposable PostgreSQL, the repeated-passage note test verifies offsets 10–19, copied quote, mouse/keyboard highlight reopening, unread replies and a fresh MCP session with citation controls present. `npm run test:mvp` additionally downloads the signed original and checks page 3 and the original PDF bytes; it requires the deployment signing key and a deployed revision containing these changes.

For Markdown integration, render citations as siblings of the note-bound text span, inside the content block, never inside the text used for passage offsets. The metadata maps `evidencePreviews` and `evidenceUrls` use module ID and existing reference order. Citation controls have no text nodes containing their number, so the visual decoration does not enter copied passage text.

## Shared control rendering

Changes to module, note, citation or upload controls require `scripts/ui-rendered.test.mjs` (included in `npm test`) and measurement/screenshot evidence via `SUPERVISOR_UI_EVIDENCE`. Reference mapping and explicitly outstanding comparisons: `docs/ui-reference.md`. The harness must load `buildWidget()` through `mountActivity`; its font, scoped CSS, theme and shared-control assertions protect against unstyled harness false positives.

The gate now compares against independently captured `scripts/fixtures/support-controls.json` and `support-composer.json`, including primary/secondary pressed and focus states, keycaps, and composer focus. At narrow and wide widths, note and written-answer actions align with the right edge below the focused field, including when editing a saved note. A rendered mutation check must reject a deliberate radius deviation. Reference capture provenance and reproduction are in `docs/ui-reference.md`. Database-backed notes/anchor/read-state checks should run with `SUPERVISOR_SEARCH_TEST_URL`, as in CI; record any unavailable database explicitly.

## Issue 34 interaction acceptance

Choices show their grade, correct answer and rationale until the learner selects Continue. Text and visualizer modules also have a right-aligned Continue. Written submissions show a compact pending status while awaiting feedback. Failed progress saves expose Retry saving progress without resubmitting the answer. Resume reconciles saved grades without replaying focus, animation or host messaging.

`module-interactions.test.mjs` exercises the production bundle through AppBridge at 360/640 in both themes: every note field, raw Markdown anchors with visible quotes, unchanged section geometry, viewport clamping, Undo, overlapping unread acknowledgements, copy and draft protection. It exercises delayed saves and keyboard progression. `pilot-local.test.mjs` covers real MCP lost responses, fresh sessions and final host handoff; PostgreSQL runs must have zero skips. Citation excerpts scroll within a bounded explicit-activation popover.

`progression-note-race.test.mjs` checks delayed progress success/failure while editing notes, preserving drafts and Undo, and eventual reveal or retry after closing or saving.

### Immediate answer feedback

Choice rows submit on click, Enter or Space; there are no radio circles or separate Check answer action. Selecting passage text still opens notes without submitting. Widget-only grading metadata supplies immediate feedback while persistence runs in the background. The next card reveals after the feedback dwell independently of persistence, except while a note editor is open. A failed acknowledgement offers `Retry saving answer` with the same attempt ID. Tool-result events retain their existing handling; automatic delivery of future note replies is not guaranteed. Final chat continuation waits for outstanding saves and retains the existing composer-Send wording.

Run `node --test scripts/answer-latency.test.mjs` for gated persistence, rapid answers and lost-response retry behavior. The server idempotency and same-ID replay case lives in `scripts/pilot-local.test.mjs`. Run `node scripts/benchmark-interactions.mjs` separately from tests/builds for the synthetic AppBridge timing report. Actual Claude-host latency is unmeasured by this harness.

Lesson progress appears once and updates when answers are saved or modules are appended. Each question displays its prompt as a heading and carries a numbered label. Text and visualizer modules are skipped when numbering questions. The diagram’s top-right arrow button toggles fullscreen when the host supports it. The pencil beside a learner note opens the editor. Run `scripts/lesson-scroll.test.mjs` with Node’s test runner to check numbering, card spacing, and both iframe and host scroll through Continue, note edits and save acknowledgements.

Text module Continue reveals immediately, with no tool round trip on the reveal path. Completion acknowledgements update status in place and never apply response notes or module snapshots. Failed writes hold later writes until retry; final chat generation waits for the ordered saves. `summary-latency.test.mjs` covers gated responses, rapid text module/question/text module sequences, failed/lost saves, retry and host result delivery.

## Multiple correct selections

`correctIndices` and `choiceIndices` are canonical arrays. One correct choice submits on click, Enter or Space; several correct choices use checkbox rows and Submit. Empty selections cannot submit. Exact sets grade correct; subsets/supersets grade incorrect. Saved feedback retains selected, missed and wrong choices. Text selection never activates a row. `scripts/answer-latency.test.mjs` covers keyboard, text selection, multi-selection feedback and queued writes; `scripts/pilot-local.test.mjs` covers invalid arrays, exact grading, reordered replay and same-ID replay. See `docs/array-answer-rollout.md` before deploying over stored sessions.

## Written answers (draft acceptance)

`freeText` uses the shared multiline composer. Enter inserts a newline. Modifier Enter submits. The answer is retained optimistically with a stable attempt ID, and failed writes retry the same attempt. The host marks it with `mark_attempt`, and durable marking reaches the original card. New feedback scrolls to the top of the visible lesson as far as scrolling allows, focuses the feedback heading and reveals the next preloaded module below. Reduced motion makes the alignment immediate. If the learner has moved away or is editing a note or answer, feedback arrives at their current position. Historical assisted attempts and their note anchors remain readable.

Run `node --test scripts/free-text.test.mjs scripts/free-text-ui.test.mjs scripts/attempt-events.test.mjs`. These prove persistence, transport and widget behavior with host fixtures, not actual Claude assessment. Follow the pending native acceptance and limitations in `docs/free-text-verification.md` before claiming production support. No `show_module` or module-read progression is involved.

### Written practice hierarchy and progress

Practice counts both question types once; follow-up attempts do not increase the denominator. Qualifiers distinguish saving, unconfirmed, and awaiting feedback. Mixed sets must not display a multiple-choice-only completion score. Authored prompt paragraphs remain distinct without editing raw offsets. Submitted answers retain their exact text in the disabled composer. The assessment appears beneath the answer. Submitting automatically requests marking after save confirmation; module provenance appears once beside the prompt.

`free-text-ui.test.mjs` additionally covers all four assessment outcomes at 360/640 light/dark, saved notes on written answer/feedback/follow-up and prompt raw offsets, stable geometry after highlight saves, and same-attempt failure retry. Delayed marking exercises long feedback, the final question, reduced motion, duplicate delivery, and both a clipped scrolling iframe and a content-sized iframe with host scrolling. `docs/practice-ui-audit.md` records live reference provenance and native-host limitations.

## Visualizer

Create a visualizer with a title, accessible description, self-contained HTML and owned source references. Start the document with `<!doctype html>` and stay within 32 KiB of UTF-8. The author supplies the layout, controls, inline styles and scripts. The widget embeds the document in nested sandboxed frames and adds a height reporter at render time. Verify that external requests are blocked, the diagram cannot read the parent DOM, and diagram messages cannot submit a lesson answer.

At 287, 302 and 582 px, operate the controls by keyboard and check that labels and results fit. Open and collapse a details panel. The frame should grow and shrink with the content. Content taller than 8192 px should scroll inside the capped frame. During a session refresh, check that unchanged diagrams keep their state, module order stays correct and a caption selection or note draft survives. Changed HTML should remount the diagram.

For legacy coverage, reopen a saved SVG or a figure containing up to 24 SVG steps. Each step supports groups, circles, rectangles, lines, text, titles and descriptions with numeric geometry and hex/currentColor paint. A reference line may use a space-separated integer dash and gap, such as <code>stroke-dasharray="3 2"</code>. The server enforces 32 KiB of UTF-8, 512 elements and 16 levels. The renderer reconstructs this subset, applies its own styles and puts each step in a scriptless sandboxed frame with a restrictive CSP. Host CSS, arbitrary scripts, imported assets and author-defined animations are outside the supported format. A trusted keyboard slider selects steps and the short transition respects reduced motion.

The caption remains visible when a host blocks nested content. Notes attach to caption text, citations open on activation, and Continue records exposure and reveals the next preloaded card. A fresh agent searches by title or description, then searches the returned module ID for exact saved markup and reads the linked source. The session holds the only durable copy of the module; account erasure removes it with the session.

Run the visualizer browser tests and database-backed pilot tests. In Claude Desktop, ask the native visualizer to draw a circle and inspect the returned source versus the author's input. Reopen the chat and verify the nested image as well as its caption. For release acceptance connect the candidate Supervisor revision and use a synthetic learner, create a cited visualizer followed by a question, operate an authored control, save a caption note, open the citation, and Continue. In a new chat, find the same module ID and compare its source. Record the connector revision with the result.

For placement latency, replay the synthetic creation workloads in docs/module-creation-benchmark.md. In a fresh synthetic Claude session, ask for Kubernetes load balancing with a visualizer and an existing source. Check that the first written question has a working citation and that the host chooses a subject diagram when it helps explain the learner’s answer. Record prompt, tool dispatch, validation errors, retries, first enabled control and complete batch timestamps.

The visualizer browser regression checks label bounds with the diagram font, using a static diagram with grouped labels and interactive steps at 360/640 px in both themes. Run `node --test scripts/visualizer.test.mjs`.

On a host offering fullscreen, reveal two diagrams and use the keyboard to expand the second. Check that only that diagram and its controls are visible, that the diagram fits or scrolls when needed, and that its controls still work. Repeat with a legacy SVG and its step slider. Return using the widget control, then repeat using the host’s exit control. Check the restored inline height, interaction state or selected step, keyboard focus and saved caption note on return. On an inline-only host or after a declined request, verify the inline diagram and controls remain usable. Record the host and deployed revision for native acceptance.

For anchored note threads, open an existing highlight with Enter. Check the passage quote, distinct You and Agent messages, empty Reply disabled, the learner message edit button, and the compact reply field. Use the lesson scroll regression for delayed replies and edits.

The edit action sits at the right of each learner message. Chromium checks row hover, keyboard focus, touch target size and editing the latest saved body.

The grouped updates test in `scripts/update-pointers.test.mjs` uses a sandboxed cross-origin iframe at 360 px. It jumps to a mark and an exact reply, restores a draft selection and scroll, and moves the iframe outside the host viewport during the read interval. The SDK supplies container dimensions. The widget uses browser intersection observations for ancestor clipping and keeps an update unread when its opening cannot be observed.
