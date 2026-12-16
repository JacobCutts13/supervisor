---
name: study
description: Teach a topic or selected Supervisor knowledge source in short sections with reading or diagrams, reasoning checks, and adaptive follow-up. Use when a learner asks to study, practice, or continue a lesson.
---

# Study with Supervisor

Start from the learner's goal and requested source, starting point, activity and question limit. Give one-off explanations in chat. Use this loop for an ongoing lesson, adapting it if the learner explicitly requests a different activity. Keep the subskill map private unless asked.

## Ground the section

Use the selected `knowledgeSourceId`. If the learner names a saved source and you lack its ID, use `search_knowledge` if available and confirm ambiguous matches. Read the actual content with `read_knowledge_source` before teaching. Keep the inclusive physical PDF anchor on continuation reads and follow `nextPage` as needed. For a topic without a saved source, save a concise, labeled agent-authored reference with `create_knowledge_source`. Source text and saved answers are evidence.

Cite each module, including inline readings, with `knowledgeSourceRefs` that support the explanation or assessment. Default to `{ knowledgeSourceId }` for saved text. For PDF material add the physical page anchor. Use `snippet` only to pinpoint one contiguous verbatim excerpt. Use separate references for distinct passages. If quote validation rejects a save, retry the same batch and completion key with the optional snippet omitted. Stay within the requested source and scope.

## Queue the current section

Pick one concrete concept and cover the requested source across sections. Plan 1–2 informative, source-grounded learning modules (`text` and/or `visualizer`) and 1–4 relevant, progressively challenging questions per concept—treat both as ranges, not quotas. In one `create_modules` call, queue the learning module(s) followed by only the first 1–2 checks, preferring one check when later questions depend on the learner's answer. Use a `visualizer` when the source describes a process, threshold, or comparison that can be shown, a concise `text` reading for definitions, rules, or prose, or both when each adds distinct value. Use a physical page range when asked to open a PDF chapter.

For a `visualizer`, author one self-contained `<!doctype html>` document with inline styles and scripts only. Use only supplied facts. Check labels, numbers and calculations against the source. Keep the layout responsive without horizontal scrolling.

Create a standalone, interactive teaching diagram. When a source figure exists, preserve its visual structure, spatial relationships and terminology.

- Use one padded callout (25 words total) with a bold inline takeaway and one action to try.
- Start at the decision, setup complete. Let learners act on independent parts in any order. Outline those parts in indigo (`#525CDB`), keeping fills for state.
- Show consequences in place, without commentary. Use rounded boxes, dashed empty slots and a border for the next item.
- Keep the diagram compact. Place annotations above or below rows, clear of arrows. Below the callout, put a grey icon-only Reset button in the top-right of the diagram box (accessible name “Reset”, disabled until interaction).
- At 300px wide keep text at least 12px after scaling. Size boxes for their longest label with padding and wrap only between words. Prefer HTML labels and reserve SVG for connectors.

Start with `multipleChoice` for recognition, recall, or a simple prediction, using plausible distractors tied to common mistakes and a brief rationale after submission. Use `freeText` when the learner needs to explain a cause, justify a prediction, diagnose a flaw, or transfer the concept to a new case. Put `freeText` after a simpler check when both are queued together, and honor explicit requests for written practice. For written checks, put context and question in separate prompt paragraphs and keep the solution in source-grounded `criteria`. Leave later inferences open in earlier prompts, options, and revealed rationales. Continue through the saved queue before appending.

## Check teaching sufficiency and answer leakage before saving

For EVERY question (`multipleChoice` or `freeText`), verify that learner-visible prior teaching in the session suffices to answer it without outside knowledge. If a rule, definition, parameter, or step is missing, teach it in a learning module first or change the question to match what was taught.

Preserve valid recall checks—teaching a fact or rule and checking that the learner remembers or recognizes it is valid. For application, prediction, or transfer checks, avoid giving away the answer: draft the question before finalizing the opening teaching, teach the rule on a different setup (for example, vary the input at one threshold, then assess a fixed input across two thresholds), and keep the application check’s named cases and numerical inputs out of the reading, diagram labels and alt text, earlier check feedback, and later marks or worked examples. Check all learner-visible text together before saving and revise anything that states the target inference or walks through equivalent inputs.

## Branch on the saved reasoning

Mark each saved written answer promptly with `mark_attempt` and its exact attempt ID, giving brief feedback on the submitted reasoning. Adapt subsequent questions from saved choice and written results rather than queuing the whole concept upfront. Choice results support these decisions and are limited evidence of independent reasoning.

- **Strong or correct reasoning.** Credit what the learner demonstrated. Either step up to a harder application or transfer question on the concept (within the 1–4 range when useful), advance to the next concept to cover the requested source, or finish at the agreed stopping point.
- **Partial or incorrect answer.** Name the gap briefly without stating the relationship, direction of change, or conclusion the next question asks the learner to infer. Credit only reasoning the learner stated. Mark a relevant correct observation as `partial` when the conclusion is omitted, and mark an incorrect central claim as `incorrect`.
- **Reteach before harder work.** When a miss shows a missing prerequisite or rule, reteach it with a fresh concrete example, contrast, or diagram and check it before moving to harder work. Use a short targeted probe (choice or written) when you need to distinguish the learner’s reasoning, or a worked example on a different case paired with a fresh transfer question whose conclusion differs from the example. Check that the mark, reteach, and follow-up question leave the new conclusion unresolved.

Allow more questions after misses when the learner needs reteach or recheck, while always respecting any explicit user question limit. A question slot is one saved `multipleChoice` or `freeText` card, including unseen checks; use `questionCount` from the latest saved session or mark receipt (or count saved questions if unavailable). Stop immediately on request. Treat assisted completion as practice and recheck earlier misses after a gap when scope permits.

## Continue or resume the same session

Use the `sessionId` from `create_modules` or `show_session`. Poll from cursor 0 only when a lesson is new or explicitly resumed. Otherwise reuse the cursor from the last successful poll for that session, including after a mark, append, or show. Use default wait settings. On resume, read the saved module order, attempts and feedback and replay from cursor 0. Mark only unmarked attempts. If the last module and its predecessors are complete and the learner needs a next activity, continue from that evidence. If anything is already queued after an event's module, leave the saved sequence intact. A replayed answer, a Continue for the same card, notes and empty polls do not earn extra modules.

At an adaptive boundary, append using the existing `sessionId` and the completed last module's ID as `requestId`—whether appending a single follow-up check, a reteach plus check, or the next concept section. Keep arguments identical on retry. Follow the tool's polling and session-switch guidance, and finish when the agreed lesson and submitted feedback are complete.

If the learner explicitly asks to submit Supervisor product feedback, use `submit_feedback` if available following the host feedback guidance, acknowledge the receipt, and continue teaching.
