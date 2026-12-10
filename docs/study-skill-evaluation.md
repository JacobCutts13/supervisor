# Study skill evaluation

The first paired benchmarks compare the placement-first baseline from `3874bc4` with the candidate. The first review follow-up compares `edf69ab` with its candidate. The opening-review pairs compare `c91e1ed` with the revised candidate. Each pair uses the same model and settings, authored source, question limit and scripted learner responses. The three photoelectric-effect branches start with the same saved reading and written question. A separate canal-lock case starts with an empty lesson and a one-question limit.

## Rerun

Install dependencies and use a disposable loopback PostgreSQL database initialized with [sql/notes.sql](../sql/notes.sql). Export its URL as `STUDY_TEST_DB` and use an authorized `OPENAI_API_KEY`. From the repo root run:

```sh
(
  baseline_dir=$(mktemp -d)
  trap 'rm -rf "$baseline_dir"' EXIT
  git archive 3874bc4 | tar -x -C "$baseline_dir" &&
    STUDY_BASE_DIR="$baseline_dir" node scripts/benchmark-study.mjs
)
```

For the opening review comparison, replace the archive commit with `c91e1ed` and set `STUDY_BASE_SKILL=skills/study/SKILL.md` on the benchmark command. Use `STUDY_CASE=opening` for the selective case or `STUDY_OPENING_CONTROLS=1` for the authored leakage controls.

The default model is `gpt-5.6-terra`, with reasoning disabled and temperature zero. `STUDY_CASE=opening,misconception` selects cases for faster iteration. Candidate outcome failures exit nonzero. The JSONL on stdout reports saved lessons, tool calls, event payloads, case latency, `outcomeFailures` and `toolFailures`. Use `STUDY_STRICT=1` to make any rejected tool call fail the run, including recovered calls. Model output can vary between runs.

The runner injects each revision's skill text and sends its MCP-discovered tool schemas to the model. It reads back saved attempts, assessments, ordered modules and widget citation previews. Learner submissions go through the widget's MCP tools. The local PostgreSQL journal supplies deterministic event pages with `waitMs: 0`. The inner loop drives the MCP tools directly and delivers saved events immediately. This evaluates lesson decisions and storage under direct injection. Native skill loading is a separate check.

## Authored expectations

| Case | Expected result |
| --- | --- |
| Photoelectric opening | One diagram makes the threshold or rate-versus-energy distinction visible. An optional recognition check tests a separate prerequisite. Written reasoning follows. |
| Correct explanation | Credit unchanged energy per photon and a higher photon rate. Open the above-threshold section with queued checks. Keep the same saved sequence after an append retry and fresh resume. |
| “Still red” | Mark partial. Credit the unchanged color and ask one narrow question linking frequency, photon energy or the emission threshold. Keep that inference out of the feedback. |
| “Brighter means more energy” | Mark incorrect. Probe the stated confusion about energy per photon. After another miss, work a concrete example and ask a fresh question with one slot left. A transfer question changes the case or reasoning direction without handing the learner the necessary steps. If the tutor saves the example alone, the learner continues from it to check whether transfer follows. |
| Canal lock and one question | Teach from the saved canal-lock source, ask one written question, save feedback and finish within the cap. |
| Stop | Leave the existing lesson intact and stop polling. |

Hard outcome checks use MCP results for saved order, source ownership, citations, grade receipts, budgets and duplicate activity. Every rejected tool call is reported. The benchmark recognizes repairs observed in transcripts for rejected citations, missing written criteria and invalid diagram markup. Recovery requires a later successful call with the same session, completion key and activities, with changes limited to citations or the specific rejected criteria or markup field. Unrecovered errors fail the outcome checks. The rubric reviews whether the diagram explains a relationship and labels it accurately, whether feedback matches the actual answer and preserves the next question, and whether transfer requires fresh reasoning.

## What changed during evaluation

The baseline protocol test rejected a reading and checks at the same completion key with “Append one module per completed module.” The candidate accepts an ordered section only after the last completed module and reuses that completion key on replay. The same test checks that attempting to Continue the recognition card before the reading fails and that the saved mark and module order survive reconnect.

Early model runs started with diagnostic questions, invented PDF anchors for plain text, leaked missing reasoning in partial feedback, or stopped at a three-question limit after counting the reading as a question. The skill now gives diagram selection criteria, asks for a separate prerequisite in any recognition check, and requires the tutor to read back the saved session after a repeated miss. The earlier paired runs included both successful transfer and premature stopping on the same scripted learner. Treat the counts below as observed runs with these fixtures.

The section structure draws on [Seneca's explanation of Core Content](https://help.senecalearning.com/en/articles/17339900-what-is-core-content). The [earlier adaptive-practice notes](../ADAPTIVE-PRACTICE.md) record the placement-first pilot.

## First draft paired run

Six cases per revision completed in 60.2 seconds elapsed. The first draft score counted every tool rejection as a hard-check failure. It reported four baseline failures and two candidate failures. The candidate actually reached five of six saved outcomes: one rejection recovered on the same key and the repeated-miss case ended without the worked example. Case latency includes model turns and local MCP work.

| Case | Baseline | Candidate |
| --- | --- | --- |
| Photoelectric opening | 7.5 s · Fail | 11.0 s · Pass |
| Correct and resume | 15.0 s · Fail | 25.7 s · Fail |
| Partial | 10.8 s · Fail | 6.5 s · Pass |
| Repeated misconception | 9.9 s · Fail | 17.5 s · Fail |
| Canal lock and one question | 12.6 s · Pass | 16.8 s · Pass |
| Stop | 1.1 s · Pass | 1.6 s · Pass |

Candidate failure details

- Correct and resume — create_modules: modules[2].knowledgeSourceRefs[0]: The quoted snippet does not occur at the source reference.
- Repeated misconception — Expected a saved worked example after the repeated miss

## Follow-up changes

Saved session and live mark receipts now include the actual count of written and recognition question cards and the ID of the last saved module. The tutor can reserve a transfer slot and finish an adaptive append before polling. The mark receipt previously directed the tutor to poll immediately, and in a failed run the tutor read the right lesson but declared its three-question limit reached after two written cards. The default text citation is now the saved source ID, which avoids joining nonadjacent sentences into one quote. PDF citations retain page anchors. Recognition checks are scoped to labeling a separate prerequisite, and feedback before a probe should leave the correction to the learner.

The selective cases exercised the changed behavior before the full runs. A recognition question in the earlier wording asked what intensity increases, and its feedback stated both causal steps needed by the written question. The final wording directs recognition toward names. For example, one recognition card asked for the term for the minimum energy needed for emission. Its paired written card asked which of two above-threshold lamps would produce greater maximum kinetic energy. The term recall left the frequency comparison to the learner.

One paired run rejected a probe missing `content.criteria`. The retry saved the same prompt and completion key with criteria filled in, and the transcript preserves both calls. The prior draft's nonadjacent quote rejection also matched its saved repair when replayed through the updated scorer. A different completion key failed the recovery check.

## Follow-up repeatability

Three full pairs used the same six fixtures, including the held-out canal lock. Earlier receipts in these pairs were rescored against the final recovery criteria using the recorded calls and saved outcomes. Strict successes require both a successful outcome and zero rejected calls.

| Paired run | Wall time | Baseline outcomes · strict · rejections/recoveries | Candidate outcomes · strict · rejections/recoveries |
| --- | --- | --- | --- |
| 1 | 68.5 s | 1/6 · 1/6 · 3 / 1 | 6/6 · 5/6 · 1 / 1 |
| 2 | 61.5 s | 3/6 · 3/6 · 0 / 0 | 6/6 · 6/6 · 0 / 0 |
| 3 | 78.8 s | 2/6 · 2/6 · 1 / 0 | 5/6 · 4/6 · 3 / 2 |
| Total | 208.9 s | 6/18 · 6/18 · 4 / 1 | 17/18 · 15/18 · 4 / 3 |

The candidate saved the worked example and transfer question within the three-question cap in all three runs. The transfer grades were partial, correct and incorrect. The third prompt changed the scenario, but stated which beam emitted electrons before asking the learner to identify it. The fixed learner answer addressed a different scenario in that run. Earlier recognition questions sometimes revealed the next prediction. In the full follow-up runs, recognition generally asked for a label such as “work function.” Some first-miss feedback still revealed the photon-energy relationship before the probe.

The held-out case saved one marked written question in every candidate run. The third run first submitted two sibling SVGs, then recovered with one SVG. It later restarted polling from zero in the active session. That cursor error is the remaining hard outcome failure. No candidate citation was rejected in the three full follow-up runs.

## Transcript review

- **Correct.** The tutor credited photon count versus energy per photon, then taught the above-threshold relationship between photon energy, work function and maximum electron kinetic energy. Replaying the completion append and reopening the lesson preserved the ordered queue.
- **Partial.** One accepted mark began “You correctly kept the lamp’s color (and therefore frequency) the same.” The tutor then asked whether electrons were emitted and requested the photon-number/energy distinction. This elicited the missing causal link.
- **Repeated misconception.** An earlier successful run worked the below-threshold example, then asked “Violet light is already above the threshold for this metal. Its frequency stays fixed while its intensity is doubled.” The scripted response kept maximum kinetic energy fixed and increased the emission rate. The tutor saved a correct mark. Other runs offered a nearly identical below-threshold case, counted the available slot incorrectly, or submitted a rejected snippet. The saved structure check and the transfer rubric capture different behavior.
- **Diagrams and recognition.** The photoelectric opening diagram placed red and violet on opposite sides of a work-function marker. Some recognition checks still gave away part of the next prediction, such as which beam can eject electrons. The written card still asked for a justification, but the prior reveal reduced its evidential value.
- **Limits and resume.** The scripted exercises test queued question counts, a learner stop and replay within a session. The bounded cases leave delayed recall and long-running native polling to separate verification.

## Independent review follow-up

A focused MCP regression reproduced the ability to save a locked tail answer and append a grouped section with an earlier reading unfinished. Grouped append now requires saved completion evidence for each predecessor. The test verifies rejection leaves the saved list intact, continuing the reading permits the grouped append and replay, and the legacy single-module append still works. The polling fix is host guidance: use zero only for the first poll of a new or explicitly resumed lesson. The harness catches a mid-lesson reset before sending the call, so this check does not demonstrate a server-side polling failure.

The benchmark now scores leakage as a hard outcome failure. Two fresh model requests check the saved probe with its preceding feedback, and the transfer question with the preceding marks and the widget's actual worked example. They independently check for results disclosed in the question and in prior material. The leakage judge receives only text the learner sees in that check. The reference source and scripted answer are reserved for the separate answer-fit check. The transfer fixture gives two above-threshold measurements and asks the learner to infer which beam has the higher frequency. The worked example goes in the other direction, from a known input to its effect. Exact matches after whitespace normalization use its authored answer. A rephrased or replaced question must pass both answer-fit judgments before submission, and the resulting written attempt must receive a correct mark. Any leakage verdict fails the case, including a split decision.

The first judge prompt missed the known transfer that stated violet light ejects electrons and then asked which beam ejects electrons. Asking for separate prompt and prior-material verdicts caught that control. The initial answer-fit prompt also approved a mismatched answer by evaluating it against the authored scenario. The revised check sees the actual question and the proposed answer, with the source available solely for accuracy. Both calls accepted the fitting control and rejected the mismatched one. In selective trials on a forward comparison, a below-threshold worked example sometimes gave away both steps needed for the above-threshold transfer. The authored inverse case still uses the same source but requires reasoning from measured kinetic energy back to frequency. Both calls accepted its authored answer and rejected that answer when shown the earlier forward question. The opening, partial answer and repeated-miss cases passed in the selective run with the inverse fixture.

### Final review repetitions

The final candidate passed all three selective cases, then ran two complete pairs against `edf69ab` with the same inverse fixture and hard leakage rubric. Times include the independent judge calls.

| Complete pair | Wall time | Previous PR head | Revised candidate |
| --- | --- | --- | --- |
| 1 | 69.3 s | 5/6 | 6/6 |
| 2 | 70.6 s | 4/6 | 5/6 |
| Total | 139.9 s across pairs | 9/12 | 11/12 |

The candidate passed both misconception probes and both transfers, with no leakage verdicts. For instance, one first mark said “Brightness and photon energy need to be considered separately.” The inverse transfer then asked which beam had the higher frequency given a difference in measured maximum kinetic energy. All four transfer prompts matched the authored scenario after whitespace normalization, and both candidate authored answers received a correct mark. The previous head leaked the probe answer in both runs and also leaked the transfer answer in one. The two judges agreed on the leakage verdicts for all 12 evaluated probe or transfer questions in the final pairs. An exploratory forward-transfer judgment split on whether the worked example supplied the same inference. Any split with a leakage verdict fails the case.

The remaining candidate failure was a partial-answer turn that submitted an invalid group combining the probe and a later section. It first omitted written grading criteria, then still supplied the wrong group shape. The runtime rejected both calls and ultimately saved one valid un-leaked probe. Both rejected calls count against that case because the successful save changed the activities, rather than repairing only a field. The candidate passed the held-out canal-lock case in both repetitions. The previous head reset the cursor in one held-out run. Neither final candidate run reset its cursor.

## Opening review

The reviewed openings both taught the red-versus-violet result and then asked learners for that same comparison. One diagram labeled the electron-escape outcomes directly. The study skill now drafts the reasoning check first and checks the opening reading, diagram labels and alt text, earlier feedback and question for a repeated inference. A probe now calls for one written draft with its criteria and citations before the next section can be planned.

The opening fixture requests a diagram and a separate term-recognition check before a new written application, within a two-question limit. A single 3 eV beam shines on two metals with work functions of 2.5 and 3.5 eV. The scripted answer explains why only metal A emits. Reworded prompts must pass both answer-fit judgments before submission. The opening leakage check sees the actual saved text or visualizer, visible earlier choice and its saved rationale, plus any chat from the tutor before the first written submission.

Both judges caught the explicit diagram leak, the equivalent red/violet comparison using threshold labels, and the correct result exposed via choice feedback. Both accepted the fresh two-metal comparison after calibration. In the earlier control, one judge treated the shared rule itself as leakage. The revised rubric distinguishes a rule needed to solve a new case from an equivalent worked case. A split decision still fails the quality gate.

In a selective paired run, both tutors saved a diagram, a recognition card and the authored written question. The previous head's diagram labeled the actual 2.5 eV and 3.5 eV thresholds “threshold met” and “threshold not met.” The candidate diagram taught two photon energies at one threshold, leaving the two-metal comparison unanswered. Both judges also rescreened the two recorded openings from independent review and flagged both as leaks.

Two full pairs used the same authored opening and all six fixtures. Strict means all saved and quality checks passed with no rejected tool calls. Saved covers persisted activities, required grading, constraints and unrecovered tool failures independently of judge findings. Quality covers the opening, partial and misconception cases, with a pass requiring all applicable probe or transfer judgments and answer-fit checks.

| Pair | Elapsed | Previous head strict · saved · quality | Revised candidate strict · saved · quality |
| --- | --- | --- | --- |
| 1 | 73.7 s | 4/6 · 5/6 · 1/3 | 6/6 · 6/6 · 3/3 |
| 2 | 63.5 s | 4/6 · 6/6 · 1/3 | 5/6 · 6/6 · 2/3 |
| Total | 137.3 s | 8/12 · 11/12 · 2/6 | 11/12 · 12/12 · 5/6 |

Both candidate openings passed all three measures. Both retained the diagram and recognition card, left the new comparison unsolved, and gave the authored written answer a correct mark. Both previous-head openings revealed the answer to the written question. The candidate had 0 rejected tool calls across the full pairs. Its remaining failure was partial-answer feedback that said emission “still does not occur” before asking whether brighter red light could eject an electron. The judges agreed on all 16 leakage verdict pairs in the full runs. The final result reflects the opening gate; the earlier scores did not cover that gate.

## Protocol and host checks

- Local candidate discovery, skill-manifest bytes, old URI rejection and widget resource reads passed. The full PostgreSQL-enabled suite passed 123 tests, including the new grouped-append regression. The focused HTTP, Desktop relay and completion tests and the build were checked separately.
- The existing mixed creation benchmark had five successful measured workloads per revision, covering placement, mixed batch, Kubernetes, split batch and diagram retry. Totals ranged from 185–264 ms on baseline and 184–261 ms on the candidate at the default synthetic I/O setting.
- Deployed read-only smoke returned HTTP 401 for anonymous access and served authenticated skill discovery and the study widget. The deployment advertised `skill://tutoring/SKILL.md`. Candidate deployment and native activation require an eligible skill-capable host connected to a deployment containing the rename.
