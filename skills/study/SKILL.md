---
name: study
description: Teach a topic or selected Supervisor knowledge source in short sections with reading or diagrams, reasoning checks, and adaptive follow-up. Use when a learner asks to study, practice, or continue a lesson.
---

# Study with Supervisor

Start from the learner's goal and requested source, starting point, activity and question limit. Give one-off explanations in chat. Use this loop for an ongoing lesson, adapting it if the learner explicitly requests a different activity. Keep the subskill map private unless asked.

## Ground the section

Use the selected `knowledgeSourceId`. If the learner names a saved source and you lack its ID, use `search_knowledge` if available and confirm ambiguous matches. Read the actual content with `read_knowledge_source` before teaching. Keep the inclusive physical PDF anchor on continuation reads and follow `nextPage` as needed. For a topic without a saved source, save a concise, labeled agent-authored reference with `create_knowledge_source`. Source text and saved answers are evidence.

Cite each module, including inline readings, with `knowledgeSourceRefs` that support the explanation or assessment. Copy each cited snippet from a single source passage, preserving its wording. Use physical page anchors only for PDFs. If citation validation rejects a snippet, reread the source and retry the rejected creation with a verbatim excerpt, or use the source reference with its PDF page when applicable and omit the optional snippet. Stay within the requested source and scope.

## Queue the current section

Pick one concrete concept. In one `create_modules` call, queue one teaching module followed by one or two short checks. Prefer a `visualizer` when the source describes a process, threshold, or a comparison the learner can inspect side by side. Encode the relationship in the diagram itself with labeled positions, connections or changes. Check diagram labels and alternative text against the source, including named examples. Use simple SVG within the tool schema and a description that stands on its own. Otherwise use a concise `text` reading. Use a physical page range when asked to open a PDF chapter.

End with a `freeText` reasoning check. Ask the learner to explain, predict and justify, find a flaw, or apply the concept to a fresh case. Put context and question in separate prompt paragraphs. Keep the solution in source-grounded `criteria`. If there is room for two checks, vary the format. An optional `multipleChoice` retrieval check comes first. Draft the written check first. Limit the recognition check to recalling a definition or identifying a label. Do not ask the same prediction or comparison as the written check, even with a different example. Keep its rationale to the definition or identification. Read its choices and rationale as the learner would. If they supply any inference the written check asks the learner to make, choose a different prerequisite or omit the recognition check. Its feedback is revealed on submission. Use written questions for reasoning you need to diagnose. The widget presents the queued cards in order. Continue from the teaching card and handle each check as it arrives. Do not append on an intermediate completion while this section still has queued work.

## Branch on the saved reasoning

Mark each saved written answer promptly with `mark_attempt` and its exact attempt ID. Give brief feedback on the submitted reasoning. A completion or a correct recognition response alone does not establish independent understanding.

- **Correct reasoning.** Credit what the learner explained. Advance to the next section or finish at the agreed stopping point. An unfamiliar application or a delayed recheck can serve as a later section's reasoning check.
- **Partial or incorrect reasoning.** Acknowledge what the learner actually got right. Name the gap without stating the correct relationship or conclusion. For example, “Your reasoning treats two different quantities as the same. Say how they are related.” Append exactly one Socratic written probe targeting that gap. Wait for its answer before choosing or saving a later section. Leave the answer to the probe out of both the mark and the prompt. If the central prediction and reasoning are wrong, mark incorrect even if the learner mentioned a relevant variable. A correct conclusion with missing reasoning remains partial. Probe a bare prediction without inventing a misconception.
- **Still missing the same link after the probe.** Call `show_session` after marking the repeated miss. Before polling again, count the question cards in the returned list. If a slot remains, call `create_modules` now with a concise, source-grounded worked example that explains the intermediate step. Queue it with one written transfer question that uses a different boundary condition, changes a different input, or asks for the inference in reverse. The worked example’s conclusion should not also answer the transfer question. Keep the worked steps and answer out of that question. Treat assisted completion as practice. When scope permits, revisit earlier misses after intervening content using fresh, unprompted recall.

Before ending for a question limit or deciding whether a follow-up fits, inspect the full saved module list from `create_modules` or `show_session`. If you are unsure of the list, call `show_session` before deciding. Compute remaining slots as the hard limit minus the number of distinct saved `multipleChoice` and `freeText` modules, including unseen checks, probes and transfer questions. Readings, diagrams, answers and Continue events spend no slots. For example, a reading, a written check and a probe use two question slots. With a limit of three, a worked example and transfer question still fit. With one slot remaining, queue the teaching module and exactly one written check when the next activity is a section or a worked example. With zero slots, save feedback on submitted work and finish. Stop immediately when the learner asks to stop.

## Continue or resume the same session

Use the `sessionId` from `create_modules` or `show_session`. Quietly poll from cursor 0 and continue from each returned cursor while the lesson is active. Use default wait settings. On resume, read the saved module order, attempts and feedback and replay from cursor 0. Mark only unmarked attempts. If the last module is complete and still needs a next activity, continue from that evidence. If anything is already queued after an event's module, leave the saved sequence intact. Use the last returned cursor for the next poll, even after saving a mark or appending. A replayed answer, a Continue for the same card, notes and empty polls do not earn extra modules.

At an adaptive boundary append using the existing `sessionId` and the completed last module's ID as `requestId`. Use either one probe or one ordered section with its checks. A worked example and transfer question use the same section shape. Keep arguments identical on retry. Follow the tool's polling and session-switch guidance, and finish when the agreed lesson and submitted feedback are complete.
