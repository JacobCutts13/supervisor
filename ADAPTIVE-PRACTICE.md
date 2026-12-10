# Adaptive practice

Baseline: main ad537c1. Policy source: Jacob's entire socratic-tutor SKILL.md, read 2026-12-03. This document records the original diagnostic-first pilot plan. The [study skill](skills/study/SKILL.md) defines the current section loop and uses the existing Continue interaction.

## Delivery phases

| Requirement | Implementation | Verification |
| --- | --- | --- |
| Intent guard, placement before teaching, 4–10 subskills and 3–5 one-at-time diagnostic questions | Phase 1: server initialization instructions in pilot/tutoring.ts; host asks in chat | Real host transcript: one-off explanation stays one-off; tutoring begins with diagnosis and no leaked solution |
| Targeted narrower probes, explanation after 2–3 failed probes or request | Phase 1 host guidance; chat avoids current MC answer exposure | Same source, two users with different expressed misconceptions must receive different targeted probes; “just tell me” explains immediately |
| Written evidence and persisted feedback | Phase 2: sibling implementation owns module schema, response persistence and UI; public naming requires Jacob approval | Submit partial and incorrect written answers, reopen in fresh chat, recover verbatim evidence and rationale |
| Earned levels and fresh-chat progress | Phase 3: persist source-linked subskills, evidence references, rationale and coverage using approved vocabulary; schema decision pending | Two independent checks including unprompted recall before promotion; retries after exposure never count; unknown coverage stays unknown; resume restores rationale |
| Delayed review and final assessment | Phase 4: host selects prior evidence after intervening practice; persistence records review outcomes; no background agent | Failed review lowers level; all target levels precede mixed assessment with one question per skill and an integrative problem |

Phase 1 is guidance only. It neither enforces host compliance nor persists a skill map. “Save state” produces a copyable chat block. No claim that full adaptive tutoring has shipped is warranted. No new public tools, schema names, dashboard, model service or recurring cost is introduced.

## Integration contract

pilot/tutoring.ts and server initialization belong to this slice. The written-answer implementation owns pilot/modules.ts and widget/persistence changes. Keep tool descriptions factual: no model-behavior directives or instructions about other tools. Once written responses can withhold answers, revise the policy's explicit chat fallback. Preserve Continue and pilot/module-messaging.ts. Current host delivery populates the composer and requires Send; successful transport is not evidence of an automatic turn.

No UI changes occur here. Any later UI implementation must cite actual Plain support-app component paths after inspecting that repository, rather than treating this document as visual evidence.

## Acceptance transcripts still required

Run both algebra and clinical reasoning examples with synthetic source material, never personal fixtures. For each subject, compare two users on the same source: one confuses a causal rule, the other an application boundary. Record the actual follow-up and whether it addresses the expressed error without revealing the solution. Include partial evidence, two failed probes, explicit explanation request, correct recognition followed by an exposed-answer retry, unknown subskills and fresh-chat resume. Deterministic protocol tests establish transport only; they cannot prove these host behaviors. Independent review is required before merge. No staging provisioning is needed.

## Protocol basis

MCP initialization supports server instructions: https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle . Installed SDK types and local typechecking validate the constructor integration. Host messaging implementation is pilot/module-messaging.ts; actual composer/Send behavior is an observed host constraint, not an MCP guarantee.
