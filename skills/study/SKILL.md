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

Pick one concrete concept. In one `create_modules` call, queue one teaching module followed by one or two short checks. Prefer a `visualizer` when the source describes a process, threshold, or a comparison the learner can inspect side by side. Encode the relationship in the diagram itself with labeled positions, connections or changes. Check diagram labels and alternative text against the source, including named examples. Use simple SVG within the tool schema and a description that stands on its own. Otherwise use a concise `text` reading. Use a physical page range when asked to open a PDF chapter.

End with a `freeText` reasoning check. Ask the learner to explain, predict and justify, find a flaw, or apply the concept to a fresh case. Put context and question in separate prompt paragraphs. Keep the solution in source-grounded `criteria`. If there is room for two checks, vary the format. An optional `multipleChoice` retrieval check comes first. Draft the written check first. For the recognition card, supply a brief definition and ask which term or label names it. Use terms or labels as choices. Leave predictions, comparisons and “what changes?” for written reasoning. Its prompt, choices and revealed rationale must leave both the written prediction and the causal steps to the learner. If the recognition card supplies either, change its topic or omit it. Its feedback is revealed on submission. Use written questions for reasoning you need to diagnose. The widget presents the queued cards in order. Continue from the teaching card and handle each check as it arrives. Do not append on an intermediate completion while this section still has queued work.

## Branch on the saved reasoning

Mark each saved written answer promptly with `mark_attempt` and its exact attempt ID. Give brief feedback on the submitted reasoning. A completion or a correct recognition response alone does not establish independent understanding.

- **Correct reasoning.** Credit what the learner explained. Advance to the next section or finish at the agreed stopping point. An unfamiliar application or a delayed recheck can serve as a later section's reasoning check.
- **Partial or incorrect reasoning.** For a first miss, the mark may name what to reconsider but must leave the correction to the probe. Credit only reasoning that was stated. Name the missing distinction without stating the correct relationship or conclusion. For example, “Your explanation treats the two quantities as the same. Compare what happens to each.” Append exactly one Socratic written probe targeting that gap. Wait for its answer before choosing or saving a later section. Leave the answer to the probe out of both the mark and the prompt. If the central prediction and reasoning are wrong, mark incorrect even if the learner mentioned a relevant variable. A correct conclusion with missing reasoning remains partial. Probe a bare prediction without inventing a misconception.
- **Still missing the same link after the probe.** Read `questionCount` and `lastModuleId` from the mark receipt. If the marked card is the tail and at least one slot remains, the next action is one `create_modules` append with exactly `[text, freeText]`. In the text, pick a concrete case, show the missing step, then give its result. In the written check, change the boundary condition, input, or inference direction so its conclusion cannot be copied from the example. This pair spends one slot. Finish the append before polling.

A question slot is one saved `multipleChoice` or `freeText` card, including unseen checks. Use `questionCount` from the latest saved session or mark. If unavailable, count only questions in the full saved list. With two slots left, spend one on a probe and reserve the other for transfer. With one slot left and a repeated miss, use the example-and-transfer pair above. With zero, save feedback and finish. Stop immediately on request. Treat assisted completion as practice and recheck earlier misses after a gap when scope permits.

## Continue or resume the same session

Use the `sessionId` from `create_modules` or `show_session`. Quietly poll from cursor 0 and continue from each returned cursor while the lesson is active. Use default wait settings. On resume, read the saved module order, attempts and feedback and replay from cursor 0. Mark only unmarked attempts. If the last module is complete and still needs a next activity, continue from that evidence. If anything is already queued after an event's module, leave the saved sequence intact. Use the last returned cursor for the next poll, even after saving a mark or appending. A replayed answer, a Continue for the same card, notes and empty polls do not earn extra modules.

At an adaptive boundary append using the existing `sessionId` and the completed last module's ID as `requestId`. Use either one probe or one ordered section with its checks. A worked example and transfer question use the same section shape. Keep arguments identical on retry. Follow the tool's polling and session-switch guidance, and finish when the agreed lesson and submitted feedback are complete.
