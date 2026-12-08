# Supervisor MVP requirements

Turn your agent into a Cambridge-style supervisor for any subject. The first release should answer one question: after practising with their own material, will a learner come back to Claude and ask Supervisor to teach them again?

## First learner journey

In Claude Desktop, a learner asks, “Teach me this chapter.” Claude offers a private Supervisor upload link. The learner chooses the chapter PDF once, returns to the same chat, and tells Claude it is ready. Claude reads the saved source in page order and calls `create_modules` once with an ordered array. They read a short text module, then answer a multiple-choice question, see why their answer was right or wrong, and can open the passage behind the explanation. If they miss, the next question asks them to apply the same idea in a different example. Tomorrow they can open a fresh chat and say, “Continue where I left off.”

## Requirements and acceptance criteria

| Learner need | What must work |
|---|---|
| Start with my own Claude subscription | An invited learner installs the extension and connects once. Claude generates the teaching content. The learner needs no developer account, API key, terminal commands, or copying JSON. A sample is available before importing. |
| Bring material on any subject | Start with one text-based PDF chapter per upload. Retain its original privately and show its title before practice. If text cannot be extracted, explain how to retry with a text-based PDF and preserve existing progress. |
| Practise and check the evidence | Support text module and multiple-choice modules. A single create_modules call can display either type alone or both in the order Claude supplies. Display each module in order and reveal each question’s feedback after its own submission. Include a reference that opens the saved PDF at its supporting page. Validate quoted snippets against that page before showing the question. If the material is insufficient, ask for more. |
| Get a useful follow-up | Record each deliberate answer as an attempt. After a miss, show the saved rationale. On the learner’s next request, Claude uses the chosen answer and the cited material to generate a fresh question. After a correct answer, advance. The learner can tell what changed and why. |
| Complete this activity | Work through the batch delivered by create_modules; each completion saves an attempt in the background. Browsing and resuming earlier modules are unavailable. |
| Trust saved progress | Retrying a submission after a lost response counts once. A stale window cannot answer a different question. Another learner cannot open the file, module, or attempts through a direct reference. |

## Attempts

The app records an attempt when the learner completes each module. Text module completion records no selected answers. For multiple choice, the attempt references the immutable module ID and records the selected choice. The widget grades optimistically using creation metadata; the server independently derives correctness and persists the attempt. Opening a module, reading a text module, following a source reference, does not create an attempt. Clicking text module Continue does.

One deliberate submission creates one attempt. The app reuses the attempt ID for a double-click or network retry. A deliberate new try gets a new ID. Claude can use the saved question and selected response when the learner asks for a follow-up in a fresh chat.

## Roadmap

Private PDF hosting, text module and multiple-choice modules, saved attempts and `search_knowledge` are live. [Hosted search verification](https://github.com/JacobCutts13/supervisor/issues/5#issuecomment-7323682300)

Each numbered item is a separately releasable product change.

1. **Add “Practise this” to a text module.** For “teach me this topic”, show a source-linked text module first. Its button asks the agent to create two multiple-choice modules about that text module: one comprehension question and one application question. Use the text module ID and its source refs. In chat, “I’m ready” has the same effect when the reading is clear. Acceptance: open text module A, discuss topic B, then click the button on A. Both questions must be about A, open its supporting source, and record an attempt only when answered.
2. **Continue after the last unanswered question.** Save every attempt. When a deliberate answer first completes the current batch of questions, let the learner see their feedback and request a Claude turn from the app. The widget sends the completed batch, results and source refs so Claude and chooses a targeted explanation, fresh modules, or a stopping point. Make the handoff apparent before submission. Test rapid answers, duplicate submissions and repeated host result delivery. None should start a second continuation. Verify the actual Claude consent/composer flow. If the host declines or cannot send, keep progress and allow “continue” in chat. A per-card regenerate action is optional and deferred. [Claude app messages](https://claude.com/docs/connectors/building/mcp-apps/send-messages.md)
3. **Save an editable note on a module.** Select text and choose **Add note**, or use a keyboard-accessible action to annotate the whole module. Show the quote in the editor and persist the note on Save. Acceptance: annotate the second occurrence of a repeated phrase, open its note editor again at that occurrence, edit the note, and follow the module’s source ref. Ship notes on original PDFs separately, with the same actions and a source-page anchor.
4. **Add free-response questions.** Show a prompt and a text field. Submitting saves the learner’s written answer as an attempt. Ask the agent to explain what the answer got right and identify a specific gap using the cited material. Acceptance: submit a partially correct answer, receive feedback addressing both parts, then verify the original answer was persisted. Trial with a learner before expanding to further module types.

Continue native file transfer and design review in parallel. [File transfer](https://github.com/JacobCutts13/supervisor/issues/3) · [Module designs](https://github.com/JacobCutts13/supervisor/issues/8)

**Lower priority — feature usage.** Once learners are using the pilot, measure first answers, requests for another batch and returns to practise. Start with observed sessions and existing attempt records. Add instrumentation where those leave a specific product question unanswered.

## Scope decisions to review

Claude Desktop and text-based PDF are proposed first-release boundaries. Confirm the first learner has a Mac or PC they actually study on before prioritising desktop over phone access. Markdown and plain text already work in the standalone prototype. URL capture, OCR, flashcards, ChatGPT distribution, and public self-service signup can follow learner feedback. Knowledge source deletion is deferred as agreed.

## Host integration

Claude’s native file-transfer feature excludes custom connectors and MCP servers. Use the private upload link as the primary entry point and retain the knowledge source ID in the tool result so the learner never copies an ID. A chat attachment alone does not give Supervisor access to the original. [Claude file-transfer support](https://support.claude.com/en/articles/18534325-send-files-to-connected-apps-and-save-files-from-them)

The learner’s Claude subscription authors the modules. Supervisor stores the original PDF, the immutable questions, and the attempts in private Blob storage. The first release needs no background model call or persistent search index. create_modules creates and displays a complete batch. Earlier modules cannot be browsed or resumed; durable records and search sources remain stored.

## Native Claude file upload

The pilot accepts a text-based PDF of up to 16 MiB and 800 pages through its browser upload. The intended Claude flow is to attach that PDF once, ask “teach me about this file”, approve the transfer, and receive modules linked to the saved knowledge source.

- **Directory submission** — Use the remote address `https://supervisor-jacobcutts.vercel.app/api/mcp`. The pilot's manually issued bearer needs an OAuth flow for individual learners. Prepare the privacy policy, support contact, documentation, tool annotations, icon and MCP App screenshots. A paid Claude account can submit.
- **Host approval** — After submitting, email `mcp-review@anthropic.com` with subject `Connector file hosts: Supervisor`. Request upload access for the exact production host `supervisor-jacobcutts.vercel.app`. Explain that Supervisor controls this Vercel deployment, all pilot learners share it, and it receives uploads on Vercel before writing to private storage. Include the Claude test account email, organization ID if applicable, and an explicit request to enable the beta for that account.
- **Implementation** — Preserve existing clients. Support MCP 2026-07-28 discovery and per-call upload capability negotiation. The installed SDK 1.32.2 lacks this support. Anthropic tested the low-level TypeScript server package 2.4.0. Its guidance calls for a separate tool with an x-mcp-file PDF argument. Agree its name before exposing it. Issue a signed, single-file upload target, bind the retry to the learner and file, verify the received size and digest, and return the same knowledge source on replay.
- **Acceptance** — First exercise discovery, transfer, retry, mismatched digest, expired target and cross-learner isolation against the server. Then install from the approved directory listing in a transfer-enabled account. In a fresh Claude chat attach a synthetic PDF once, request a lesson, and approve the first transfer. Verify the saved original against the fixture's SHA-256, open a generated module's source reference, and complete its activity. The browser-picker test covers a different path.

[Anthropic file-transfer implementation and host approval](https://claude.com/docs/connectors/building/files.md) · [Directory submission requirements](https://claude.com/docs/connectors/building/submission.md)
