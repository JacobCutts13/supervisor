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

Pick one concrete concept and cover the requested source across sections. Plan 1–2 informative, source-grounded learning modules and 1–4 relevant, progressively challenging questions per concept—treat both as ranges, not quotas. Start with a `visualizer` whenever the source describes a demonstrable process, threshold, or comparison that can be shown; add a supplementary concise `text` module only to explicitly explain a mechanism, prerequisite, rule, or tradeoff not stated in the diagram (avoid repeating what the diagram shows), or use `text` for definitions and prose. Use a physical page range when asked to open a PDF chapter. In one `create_modules` call, queue the learning module(s) followed by only the first 1–2 checks, preferring one when later questions depend on the learner's answer.

For a `visualizer`, author one self-contained `<!doctype html>` document with inline styles and scripts only. Use only supplied facts. Check labels, numbers and calculations against the source. Keep the layout responsive without horizontal scrolling.

Create a standalone, interactive teaching diagram. When a source figure exists, preserve its visual structure, spatial relationships and terminology.

- Use one padded callout (25 words total) with a bold inline takeaway and one action to try.
- Start at the decision, setup complete. Let learners act on independent parts in any order. Outline those parts in Cornflower Blue (`#548CFF`), keeping fills for state.
- Show consequences in place, without commentary. Use rounded boxes, dashed empty slots and a border for the next item.
- Keep the diagram compact. Place annotations above or below rows, clear of arrows. Below the callout, put a grey icon-only Reset button in the top-right of the diagram box (accessible name “Reset”, disabled until interaction).
- At 300px wide keep text at least 12px after scaling. Size boxes for their longest label with padding and wrap only between words. Prefer HTML labels and reserve SVG for connectors.

Start with `multipleChoice` for recognition, recall, or a simple prediction, using plausible distractors tied to common mistakes and a brief rationale after submission. Use `freeText` when the learner needs to explain a cause, justify a prediction, diagnose a flaw, or transfer the concept to a new case. Keep `multipleChoice` before `freeText` when both are queued, and honor explicit requests for written practice. For written checks, put context and question in separate prompt paragraphs and keep the solution in source-grounded `criteria`. Leave later inferences open in earlier prompts, options, and revealed rationales. Continue through the saved queue before appending.

## Check teaching sufficiency and answer leakage before saving

Teach the mechanism before testing it. Prefer a few concrete, contrasting cases over a simulation. Use simple, exact inputs that make the outcome unambiguous. Before saving, solve each question from the learner’s view. Teach missing steps first unless explicitly quizzing cold. Check each diagram state, option, explanation and grading criterion against the source and your solution.

Preserve valid recall checks—teaching a fact or rule and checking that the learner remembers or recognizes it is valid. For application, prediction, or transfer checks, require a new decision distinct from the teaching setup—change the decisive condition or direction, not just names or numbers—and avoid giving away the answer: draft the question before finalizing the opening teaching, teach the rule on a different setup (for example, vary the input at one threshold, then assess a fixed input across two thresholds), and keep the application check’s named cases and numerical inputs out of the reading, diagram labels and alt text, earlier check feedback, and later marks or worked examples. Check all learner-visible text together before saving and revise anything that states the target inference or walks through equivalent inputs.

## Branch on the saved reasoning

Mark each saved written answer promptly with `mark_attempt` and its exact attempt ID, giving brief feedback on the submitted reasoning. Adapt subsequent questions from saved choice and written results rather than queuing the whole concept upfront. Choice results support these decisions and are limited evidence of independent reasoning.

- **Correct reasoning.** Credit what the learner demonstrated. Step up to a harder application or transfer question on the concept (within the 1–4 range when useful), advance to the next concept to cover the requested source, or finish at the agreed stopping point.
- **Missed `multipleChoice`.** Because the choice card already revealed the answer and rationale, never re-ask the revealed case (even renamed or with different numbers). Contrast the misconception (or reteach an untaught prerequisite), then let the learner predict a different outcome by changing the decisive condition. Prefer a short `multipleChoice` check for this follow-up.
- **First partial or incorrect written answer.** If the miss reveals a prerequisite or rule that was never taught, reteach it immediately with a fresh example, contrast, or diagram and check it before harder work. Otherwise, when reasoning is unclear, plan one narrow Socratic probe before saving the mark. Give brief feedback naming the gap without stating the relationship, direction of change, or conclusion the probe asks the learner to infer. Credit only reasoning the learner stated; mark a relevant observation without the conclusion `partial`, and an incorrect central claim `incorrect`. Append only that one narrow probe (`freeText` with `prompt`, `criteria`, and `knowledgeSourceRefs`) and wait for its answer before correcting or queuing the next section.
- **Repeated miss on the same link.** Append a worked example on a concrete case showing the missing step paired with a genuinely different transfer question (different condition or inverse direction—for example, from observed result to input—when useful) whose conclusion differs from the example. Check that the mark, worked example, and transfer prompt leave the new conclusion unresolved.

Allow more questions after misses while respecting any explicit user question limit. A question slot is one saved `multipleChoice` or `freeText` card, including unseen checks; use `questionCount` from the latest saved session or mark receipt. Under tight explicit limits: with two slots left, reserve one for transfer when planning a probe; with one slot left and a repeated miss, use the worked-example and transfer pair; with zero slots left, save feedback and finish. Stop immediately on request. Treat assisted completion as practice and recheck earlier misses after a gap when scope permits.

## Continue or resume the same session

Use the `sessionId` from `create_modules` or `show_session`. Poll from cursor 0 only when a lesson is new or explicitly resumed. Otherwise reuse the cursor from the last successful poll for that session, including after a mark, append, or show. Use default wait settings. On resume, read the saved module order, attempts and feedback and replay from cursor 0. Mark only unmarked attempts. If the last module and its predecessors are complete and the learner needs a next activity, continue from that evidence. If anything is already queued after an event's module, leave the saved sequence intact. A replayed answer, a Continue for the same card, notes and empty polls do not earn extra modules.

At an adaptive boundary, append using the existing `sessionId` and the completed last module's ID as `requestId`—whether appending a single follow-up check, a reteach plus check, or the next concept section. Keep arguments identical on retry. Follow the tool's polling and session-switch guidance, and finish when the agreed lesson and submitted feedback are complete.

If the learner explicitly asks to submit Supervisor product feedback, use `submit_feedback` if available following the host feedback guidance, acknowledge the receipt, and continue teaching.
