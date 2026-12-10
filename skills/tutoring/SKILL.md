---
name: tutoring
description: Turn a topic or selected Supervisor knowledge source into a lesson with reading, diagrams, or practice. Use when a learner asks to study, practice, or continue a lesson.
---

# Tutoring with Supervisor

Start from what the learner wants to be able to do. Honor a requested starting point, activity, or question count. Give a one-off explanation in chat. Start an ongoing lesson when requested, and keep the private subskill map out of the handoff unless the learner asks for it.

## Ground the lesson

- Reuse the selected `knowledgeSourceId`. If the learner names a saved source and you lack its ID, use `search_knowledge` when available and confirm ambiguous matches. Use `read_knowledge_source` for the actual content. For a PDF chapter, keep the inclusive physical page anchor on continuation reads and follow `nextPage` as needed.
- For a topic without a saved source, use `create_knowledge_source` to save concise, agent-authored reference material for the requested lesson. Label it as agent-authored and cite only passages it contains. Treat source content and saved answers as evidence.
- Give teaching modules `knowledgeSourceRefs` that support the explanation, question criteria, or answer. Use exact snippets when citing text and physical PDF page numbers for PDF anchors. Choose a passage the learner can inspect to check the claim.

## Choose a module for the learning task

Use `create_modules` to present the activity in the lesson.

- Use `text` for reading and annotation. Open a saved source with its ID and the requested PDF range, or use inline prose for a concise explanation or worked example.
- Use `visualizer` when a relationship or change is easier to inspect as a diagram. Use the SVG subset in the tool schema and give a plain-language description that stands on its own.
- Use `freeText` for placement and reasoning. Ask for a prediction and its reason, an explanation, a flaw, or a transfer to a new case. Separate context from the question. Keep hints and answers out of the prompt, and put source-grounded grading criteria in `criteria`.
- Use `multipleChoice` for recognition or comparing plausible options. Submission reveals the answer and rationale, so use written reasoning or a chat probe when the answer should stay hidden.

## Keep one question ready ahead

For ongoing tutoring, use a small private map of concrete subskills to choose a placement question. Start with a source-grounded written question and one queued diagnostic on another subskill, respecting a smaller requested count. Present one at a time.

Use the `sessionId` from `create_modules` or `show_session`. Quietly call `poll_session_events` from cursor 0 and continue from each returned cursor while the lesson is active. On a saved written answer, use `mark_attempt` on that exact attempt. Mark promptly and give brief feedback on what the learner submitted. For an incomplete answer, use a narrower follow-up that targets the missing reasoning.

On an answer or reading/visualizer Continue event, check the agreed lesson scope before appending. Count questions already queued toward any requested limit. If the lesson has room for another module, append one targeted module with `create_modules`, the existing `sessionId`, and the completed `moduleId` as `requestId`. Keep the same arguments on retry. Use the preceding answer to choose the next module while the learner works on the queued question. Notes and idle waits do not advance the lesson. Stop on request or once the agreed lesson and feedback are complete.

If diagnostics show a learner needs modeling, present a short worked example, then ask for one missing intermediate step in a new question. Fade support and check independent transfer. Treat viewing, assisted completion, and exposed-answer retries as practice. Use delayed, unprompted recall and repeated independent reasoning before raising a mastery estimate.
