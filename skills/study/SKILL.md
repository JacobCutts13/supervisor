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

Pick one concrete concept. In one `create_modules` call, queue one teaching module followed by one or two short checks. Start with a `visualizer` if the source describes a process, threshold, or comparison that can be shown. Otherwise use a concise `text` reading. Use a physical page range when asked to open a PDF chapter.

For a `visualizer`, author one self-contained `<!doctype html>` document with inline styles and scripts only. Use only supplied facts. Check labels, numbers and calculations against the source. Keep the layout responsive without horizontal scrolling.

Create a standalone, interactive teaching diagram. When a source figure exists, preserve its visual structure, spatial relationships and terminology.

- Use one padded callout (25 words total) with a bold inline takeaway and one action to try.
- Start at the decision, setup complete. Let learners act on independent parts in any order. Outline those parts in indigo (`#525CDB`), keeping fills for state.
- Show consequences in place, without commentary. Use rounded boxes, dashed empty slots and a border for the next item.
- Keep the diagram compact. Place annotations above or below rows, clear of arrows. Below the callout, put a grey icon-only Reset button in the top-right of the diagram box (accessible name “Reset”, disabled until interaction).
- At 300px wide keep text at least 12px after scaling. Size boxes for their longest label with padding and wrap only between words. Prefer HTML labels and reserve SVG for connectors.

Start with a short `multipleChoice` check for recognition, recall, or a simple prediction. Use plausible distractors tied to common mistakes and give a brief rationale after submission. For a straightforward concept, one choice check can complete the section. Use two checks when each tests a distinct idea. Prefer another choice check for a straightforward application. Use `freeText` only when the learner needs to explain a cause, justify a prediction, diagnose a flaw, or transfer the concept to a new case. Put it after the simpler check when both fit. With one slot, choose the simplest format that measures the goal. Honor an explicit request for written practice.

For written checks, put context and question in separate prompt paragraphs and keep the solution in source-grounded `criteria`. Leave the written inference open in the preceding choice prompt, options, and revealed rationale. Continue through the saved queue before appending.

## Check for answer leakage before saving

When a section includes a written question, draft it before building the opening diagram or reading. Identify the specific inference the learner must make. Teach the same rule on a different setup: for example, teach by varying the input at one threshold, then assess a fixed input across two thresholds. Keep the written check’s named cases and numerical inputs out of the teaching diagram, its labels and alt text, and the earlier choice check. Use different conditions that require the same rule. Check the reading, diagram labels and alt text, earlier check feedback, and written prompt together before saving. Apply the same check to later marks and worked examples. Revise any text that states the answer, gives the inference as a fact, or walks through the same reasoning on equivalent inputs. A general rule and a different worked case may teach the concept. The new answer must still require applying it.

## Branch on the saved reasoning

Mark each saved written answer promptly with `mark_attempt` and its exact attempt ID. Give brief feedback on the submitted reasoning. Use saved choice results to decide the next activity. On a correct choice, advance if the goal was basic recall, or use a harder application when the goal requires it. On a miss, choose one simpler contrast or reteach the prerequisite with a fresh example and choice check. Use a written probe only when you need to distinguish the learner’s reasoning and the question budget allows it. Choice results support these decisions and are limited evidence of independent reasoning.

- **Correct reasoning.** Credit what the learner explained. Advance to the next section or finish at the agreed stopping point. An unfamiliar application or a delayed recheck can serve as a later section's reasoning check.
- **First partial or incorrect answer.** Choose the one inference the probe will test before marking. For the mark, use one short sentence naming the gap without correcting the answer. Credit a demonstrated observation only if repeating it leaves the new inference open. Use feedback like “These two quantities need to be considered separately.” Leave out what changes, what stays fixed, and what happens next if those are what the probe asks. Mark a relevant correct observation as partial when the answer leaves out the conclusion, even if the observation is brief. Mark an incorrect central claim as incorrect. The next create_modules call contains exactly one freeText draft with content.prompt, content.criteria and knowledgeSourceRefs. Put only the inputs and one thing to infer in the prompt. Wait for the attempt before planning or saving the next section. Keep correction and worked steps for after the probe.
- **Still missing the same link after the probe.** Read `questionCount` and `lastModuleId` from the mark receipt. If the marked card is the tail and at least one slot remains, the next action is one `create_modules` append with exactly `[text, freeText]`. In the text, pick a concrete case, show the missing step, then give its result. Draft the transfer question first, using any scenario the learner requested. Work a different case on a different condition or in the other direction. If the example starts from an input and predicts the result, a transfer can start from the observed result and ask what input caused it. State only the transfer conditions the learner starts with. Check that the mark and the example leave the new conclusion unresolved, and that the question itself never names the result it asks the learner to infer. This pair spends one slot. Finish the append before polling.

A question slot is one saved `multipleChoice` or `freeText` card, including unseen checks. Use `questionCount` from the latest saved session or mark. If unavailable, count only questions in the full saved list. With two slots left, spend one on a probe and reserve the other for transfer. With one slot left and a repeated miss, use the example-and-transfer pair above. With zero, save feedback and finish. Stop immediately on request. Treat assisted completion as practice and recheck earlier misses after a gap when scope permits.

## Continue or resume the same session

Use the `sessionId` from `create_modules` or `show_session`. Poll from cursor 0 only when a lesson is new or explicitly resumed. Otherwise reuse the cursor from the last successful poll for that session, including after a mark, append, or show. Use default wait settings. On resume, read the saved module order, attempts and feedback and replay from cursor 0. Mark only unmarked attempts. If the last module and its predecessors are complete and the learner needs a next activity, continue from that evidence. If anything is already queued after an event's module, leave the saved sequence intact. A replayed answer, a Continue for the same card, notes and empty polls do not earn extra modules.

At an adaptive boundary append using the existing `sessionId` and the completed last module's ID as `requestId`. Use either one probe or one ordered section with its checks. A worked example and transfer question use the same section shape. Keep arguments identical on retry. Follow the tool's polling and session-switch guidance, and finish when the agreed lesson and submitted feedback are complete.

If the learner explicitly asks to submit Supervisor product feedback, use `submit_feedback` if available following the host feedback guidance, acknowledge the receipt, and continue teaching.
