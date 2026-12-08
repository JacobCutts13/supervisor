# Upload and reopen a PDF

## Sub-features

Upload and reopen a PDF.

## How to get to it (user POV)

Ask Claude to teach from a PDF, drop a text-based PDF onto the upload card or activate Choose PDF, and wait for the continuation request in chat. Hosts without MCP Apps can use the browser upload link.

## Driving it with the harness

Run `node --test --test-name-pattern="upload picker" scripts/ui-rendered.test.mjs` to check the drop cue, keyboard picker, retry and chat request at 360 and 640 pixels in both themes.

Run `npm run test:mvp`. The downloaded original must match the uploaded bytes, and a reference after a blank page must still open page 3.

## Gotchas

A signed link expires after 30 minutes. Another learner must be denied access by source ID.

## PDF attached once in Claude

Run `npm test` for the local HTTP transfer test. It checks concurrent retries and byte-for-byte readback using a local Blob substitute.

For the simulated host, set SUPERVISOR_URL to the full MCP endpoint and supply SUPERVISOR_TOKEN and SUPERVISOR_OTHER_TOKEN for two fresh learners on that deployment. Run `npm run test:transfer`. To exercise target expiry, set SUPERVISOR_EXPIRY_WAIT_MS slightly above the configured target lifetime. The test creates private learner records and reports the fixture digest in unpadded base64url.

The harness discovers the PDF argument, requests a target, sends the original bytes, and repeats the tool call with the returned state. It exercises capability negotiation, digest mismatch, replay, learner isolation, a module reference and module creation. See [Anthropic's transfer contract](https://claude.com/docs/connectors/building/files.md).

For live acceptance, install the approved directory listing in a transfer-enabled Claude account with uploads enabled. Start a fresh chat, attach `scripts/fixtures/library.pdf` once, ask “teach me about this file”, and approve the transfer. Open the generated module's source reference, download the original, and compare its SHA-256 with the fixture using `shasum -a 256` on both files. Complete the activity and verify the host handoff includes results and source references. Record the approval prompt, page, digest and completed module. Report simulated host and live Claude results separately.

Directory review also checks titles and permission hints on every listed tool. The local native upload test checks both tool lists and exercises the browser form with omitted and null file arguments.

For signed-in acceptance use a new synthetic learner and a uniquely marked one-page PDF. Record its filename, page-one marker and SHA-256 before attaching it. Ask “Use Supervisor to teach me from the attached PDF. Save a summary with a page reference.” Approve the tool and file transfer when prompted and record the consent shown. Check the marker in the summary, open the source on page one, download the original and hash it. Start a fresh chat on the same account and ask “Use Supervisor to reopen my latest saved module and show its source.” Match the module, page and marker without attaching anything again. Keep tokens and signed links out of evidence.

## In-chat picker

With no file supplied, `upload_knowledge_source` exposes the upload MCP App. It uses the shared module stylesheet and host theme integration. Choose PDF is keyboard accessible; dropping a PDF starts the same upload. The original signed `/api/source` POST saves and validates the PDF before the card requests continuation through `moduleMessaging`.

The app declares the upload origin in resource CSP. The signed endpoint permits credential-free CORS; the grant still determines the learner and source. Native host file transfer and the ordinary browser form remain available. The status GET uses the same grant and reports only finalized sources. A reopened app displays a saved source without automatically sending another message. An external browser completion does not notify an already-open card or wake an idle host: return to chat explicitly. An expired grant requires reopening from chat; saved sources remain readable by their ID through authenticated MCP.

The card attempts continuation once after its own successful upload. Host rejection, missing messaging capability and transport uncertainty keep the source saved and show its ID for continuing in chat. Acceptance is not evidence of a generated response. No continuation is sent for failed validation.

`node --test scripts/native-upload.test.mjs` drives the picker through an SDK host bridge and actual source HTTP handler with isolated in-memory Blob storage. This is scripted evidence, not live Claude acceptance. Database-backed checks use `SUPERVISOR_SEARCH_TEST_URL`; never use a personal learner for acceptance.

Local browser coverage includes 360/640 widths, light/dark host themes, keyboard file selection, empty/oversize/invalid PDFs, interrupted-request retry, accepted/declined/uncertain/unsupported messaging and fresh-card reopen without duplicate notification. The local Chromium harness disables loopback-network checks solely to reach its disposable HTTP server.

## Upload control evidence

`npm test` includes production-build upload scenarios at 360/640 in light/dark: browser filechooser activation, pending disable, server failure, synthetic DataTransfer drop/retry, duplicate-drop prevention, saved source, and explicit staged-message Send guidance. `SUPERVISOR_UI_EVIDENCE` saves screenshots. These synthetic network/gesture cases do not replace native OS picker/drop or Claude chat acceptance.

## Agent-supplied text

`create_knowledge_source({title, content})` saves exact UTF-8 plain text or Markdown (up to 256 KiB) without a file upload. The source is private to the authenticated owner. Identical title/content retries return the same source ID; changing either creates a new source. Markdown URLs are literal content and are not fetched or verified.

Read with `read_knowledge_source`: text returns `title`, `content`, and agent-supplied provenance. Use `knowledgeSourceRefs` with a matching `snippet` and no PDF anchor. Search returns snippets without PDF page anchors. Citation previews display agent-supplied text and open a safe text/plain original. Existing PDF uploads retain physical page anchors. Account erasure removes the same owner-scoped source prefix and search chunks.

Local behavioral coverage: `node --test scripts/text-source.test.mjs`.

The native-upload test also sends a generated 395-page PDF larger than 5 MiB through the browser chunk transport, retries it, resolves the chapter heading, reads physical pages 198–222 and checks the opened module and citation. Set SUPERVISOR_LOCAL_BOOK to a local 395-page original with those boundaries to exercise the same in-memory test privately.

Source-backed text modules place figures before a numbered Figure or Fig. caption at the start of an extracted line. The widget loads page-specific signed PNGs as the reader approaches them. A single upright bitmap with a clear caption boundary can be cropped from the composed page. Ambiguous geometry, including vector-only diagrams, shows the original page inline. Pages without a recognized caption receive one full-page rendering when PDF bitmap operations or visible vector artwork are detected. The vector check masks text at thumbnail resolution, so very pale or tiny artwork can be missed. Ordinary text pages retain their text-only layout.

The native-upload test checks physical excerpt boundaries, exact text offsets and link revocation. The hosted MVP test opens a synthetic vector figure at 360px, enlarges it by keyboard, returns to the same control and scroll position, then saves and reopens a note on the following sentence. It delays and rejects the first lazy page-image request while a note draft is open, and checks that the authenticated single-page refresh preserves the editor and scroll position.

Source-backed PDF readings use line geometry to group headings, paragraphs, lists, code and aligned table rows. The display maps text runs to the original normalized offsets. Uncertain columns retain a link to an inline rendering of the original page. Run `node --test scripts/pdf-layout.test.mjs` for narrow and desktop reader checks.
