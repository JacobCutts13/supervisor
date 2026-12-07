# Written practice UI audit

Implementation base: `ff77374` (latest origin/main fetched 2026-12-07). Reference: live support-app `1c86b145b4ce5b9ccbb0e5da567f1d55ccc0293e`.

## Source findings and changes

- Practice filtered to multipleChoice, causing written-only `0 of 0`. Both question types now count once, irrespective of follow-up count. Answered means an answer was submitted, not that it is correct or completed. Saving, unconfirmed, awaiting marking and follow-up counts qualify that total. Mixed sets never present the multiple-choice-only “Set complete … correct” score.
- Markdown prompt paragraphs became adjacent inline spans. This can render `power.Walk` despite separate stored paragraphs. Paragraphs now retain visual boundaries; no source string, Markdown position or historical attempt is rewritten. Existing generated “Diagnostic 1 of ~4” wording stays intact. Tool guidance asks future prompts to omit counters and separate context from question.
- The whole prompt inherited heading type. Question prompts use 14px/20px text; authored context paragraphs use normal weight, with the last paragraph slightly emphasized. This is presentation of existing paragraphs, not semantic inference or a new schema field.
- Actual aiAssistantComposer.tsx uses a small primary labeled Send button, without keycaps. Written submission now uses that pattern, with modifier-Enter guidance below it. Existing note keycaps retain their measured Button/Kbd styles. Enter/IME/repeat safeguards remain.
- Attempts now group a labeled response, labeled assessment panel and follow-up. Correct/incorrect panels reuse existing grading tokens; partial/unassessable use neutral panels and truthful labels. Completed marking without follow-up hides the redundant composer and leaves Continue. Historical attempts remain visible.
- Module references stay at the prompt. They are module-level provenance, not separately attributed evidence for every learner answer and tutor sentence. Repeated isolated reference rows were removed; all note-bound passages retain their original field and offsets.
- Written note overlays were detached because annotation ran before the cached view reached its section. Overlays now live with the retained attempt. A note-state signature refreshes highlights after saving.
- Choice-row selectors accidentally styled note highlights (`role=button`) as padded flex rows. Scoping them to direct fieldset children fixes the shared layout shift on every module type.
- Written save status participates in existing ordered-write/failure gating. Unconfirmed written attempt IDs retain their write slot for retry. A retry uses the original attempt and answer.

## Cross-component audit

Summary Markdown, single/multi choice, notes, citations and upload already share 14px body type and action controls. Their existing rendered tests cover light/dark, 360/640, desktop/touch, disabled/hover/pressed/focus, upload pending/error/retry, note failure and draft retention. The focused shared fixes are paragraph boundaries and choice-selector leakage. Choice answer affordances and summary/section borders remain product-specific; support-app has no equivalent learning-card grading surface. No unsupported claim of exact outer-card parity is made.

The screenshot appears scaled, but its CSS viewport, host zoom, device pixel ratio and host variables are unavailable. It establishes hierarchy problems, not exact pixel deltas. Host-provided colors/fonts can override local defaults; no arbitrary border/color override was added to compensate for an unknown host environment.

## Reference evidence

Read live aiAssistantComposer.tsx/.css.ts, button.css.ts, Kbd.css.ts, reset.css, base.css.ts and theme dependencies. The referenced CSS/reset/theme/Button/Kbd files have no diff from the previous independently captured `d09249a…` revision. Rebuilt the actual composer CSS fixture outside the repository; generated asset names remain `main-HKY46P6u.css` / `main-BMimLIcg.js`. Recaptured loaded-font typography and five-line heights: 14px, normal line height, 101px at both widths/themes, retained on toolbar focus. Updated capture provenance to record the supplied source checkout's actual revision instead of a hard-coded SHA.

This is an isolated actual-CSS render, not the full support-app React application. Existing Button/Kbd chrome comparisons use their earlier independent Storybook measurements, supported by the unchanged source diff. Private compiled assets/fonts stay in `/tmp/supervisor-current-reference`; none is committed. Supervisor continues to bundle the existing open-license Fontsource Inter and original icon geometry.

## Verification and review handoff

`free-text-ui.test.mjs` drives the production widget through AppBridge: written-only/mixed progress, saving/unconfirmed/retry, all four assessment outcomes, paragraph separation, raw prompt offsets, saved notes on answer/feedback/follow-up, stable note geometry, SSE duplicate delivery, draft/focus retention, keyboard/IME, and hidden loading content with retained dimensions. Screenshots and measurements use synthetic content only.

Native Claude web/Desktop acceptance remains separate and pending. No local build was deployed, so deployed harness results would not verify this branch. Review ordered writes and cached-view note lifetime carefully, then deploy a reviewed revision and complete the native host checks in `free-text-verification.md`. Do not merge before independent review.

Validation on Node 22.22.2, local Chromium, disposable PostgreSQL 15 at port 18779 (search, notes and feedback migrations applied):

- `SUPERVISOR_SEARCH_TEST_URL=postgresql://127.0.0.1:18779/postgres SUPERVISOR_FEEDBACK_TEST_URL=postgresql://127.0.0.1:18779/postgres SUPERVISOR_UI_EVIDENCE=/tmp/supervisor-practice-evidence npm test`: 78 passed, zero failures/skips. Transcript: `/tmp/supervisor-practice-tests-final.log`.
- `npm run build`: passed. Transcript: `/tmp/supervisor-practice-build.log`.
- Additional focused completed-marking cases exercise every outcome without a follow-up, in both themes, ensuring a deliberate Continue, successful continuation acknowledgement and no redundant composer. All 11 written UI cases passed independently.
- A prior concurrent run exposed a virtual-clock setup race (`pauseAt(new Date())` could target the past). The timing test now installs a fixed virtual epoch before pausing at a fixed later instant; its 149ms/150ms behavior assertions are unchanged. The final full run passed all 78 tests.
- Unauthenticated deployed endpoint doctor: HTTP 401. This is endpoint protection only, not verification of this local revision. Deployed `test:mvp` / `test:pilot` and native Claude acceptance were not run: no branch deployment or local signing key is available.

Synthetic written-state screenshots and measurements are committed in `docs/ui-evidence/practice/`. The evidence-only capture expands the test iframe to include the full attempt history; interaction assertions run first in its usual 780px viewport. The fixtures show all four outcomes together for comparison, with saved note highlights. Existing shared-control, summary/choice, citation, notes and upload evidence from this run remains in `/tmp/supervisor-practice-evidence`.
