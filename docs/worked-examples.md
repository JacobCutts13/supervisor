# Worked examples with existing modules

This document records the original worked-example and missing-step design. In the [study skill](../skills/study/SKILL.md), the default response to a repeated miss queues a worked example and a fresh transfer question.

Schema choice: compose `text` + `freeText` (optionally `multipleChoice` for recognition). No new public type, persistence field, control or progress counter. Numbered steps are ordinary markdown, retaining existing notes and citations. Repeat relevant steps inside the missing-step prompt because previous cards need not remain on screen. Store the answer in written assessment criteria, not visible text module text.

Selection follows diagnosis. Novices can receive explicit modelling; a demonstrated misconception gets an example targeting that misconception after narrower probing. Independent learners can skip directly to transfer. Pre-save the sequence to preserve local Continue, and mark each saved written answer as it arrives. Later batches fade support according to actual evidence.

Assisted first attempts are not automatically tagged by persistence: the host must explain the assistance in its assessment rationale and must not use them for mastery. This is host policy, not a server-enforced mastery system.

## Synthetic acceptance cases

Algebra source: “Applying the same operation to both sides preserves equality.” After diagnostic confusion about balance, show `2x + 4 = 10 → 2x = 6 → x = 3`, explaining both operations. Missing-step prompt: `3x + 6 = 18`; supplied step “subtract 6 from both sides”; ask for the resulting equation and why equality holds. Criteria require `3x = 12` and equal subtraction. Transfer: solve `5x − 7 = 13` and justify the operations, without hints. The worked example and completion are assisted evidence; immediate transfer alone cannot earn mastery.

Conceptual clinical source (fictional training rule, not clinical advice): “In this simulation, an observation records what was seen; an interpretation proposes what it means. An interpretation requires supporting observations.” Model classifying “the simulated monitor displays 80” as observation and “the device may be faulty” as interpretation. Missing step: show “a second simulated display disagrees”; ask why “one device may be faulty” is an interpretation. Criteria require distinguishing observed disagreement from a proposed explanation; reject certainty unsupported by the source. Transfer: classify and justify a new fictional observation/inference pair without supplied steps. Do not infer diagnoses or treatment.

For both: verify partial answers get targeted feedback before Continue; previous necessary steps remain visible in the prompt; text selection supports notes and citations; batch progression keeps one counter and does not fetch a next module. Check fresh resume preserves the rationale about assistance. Native host transcripts remain required to establish generation behavior; deterministic transport tests cannot prove pedagogical compliance.

Pedagogical basis: [NSW CESE practice guide](https://education.nsw.gov.au/content/dam/main-education/about-us/educational-data/cese/2017-cognitive-load-theory-practice-guide.pdf), strategies 1–3 and 5: match prior knowledge, model worked solutions, gradually increase independent work, and colocate essential information. These are teaching principles, not evidence of Supervisor learning outcomes.
