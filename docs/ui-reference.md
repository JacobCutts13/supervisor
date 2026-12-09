# Shared widget controls and reference gates

Supervisor base: `52085c100d826e9db8486be012e8f6ec5e7baab7`. Actual support-app source: `d09249a446d3094c2bc5da31118818efdc85aa21`, inspected under `/Users/jacobcutts/dev/plain/support-app`.

| Actual support source | Supervisor implementation | Compared behavior |
| --- | --- | --- |
| components/ui-library/button.css.ts and button.stories.tsx | pilot/ui.ts, pilot/ui.css | Small icon-leading primary/secondary normal, hover, pressed, disabled, keyboard focus; 28px desktop geometry; 6px radius; 5/8/5/6px insets; semantic fills/text/elevation |
| ui/Kbd/Kbd.tsx and Kbd.css.ts | note shortcut renderer, pilot/ui.css | Actual Button shortcut uses medium 18px caps/11px type; one cap per key with 2px gap; on-solid, base, disabled and dark variants; bold 550 light/600 dark |
| components/ai-assistant/aiAssistantComposer.css.ts | .ui-composer, .ui-toolbar | 8px textarea inset/radius, right-aligned actions 8px below the field, 60px minimum, 30vh maximum, unconditional content sizing, no resize handle when field-sizing is supported, green focus wrapper, theme elevation |
| ui/theme/theme.ts, theme.css.ts, colors/colors.css | shared semantic custom properties | Base/muted/solid/on-solid roles, focus blue, composer green, light/dark shadows |
| packages/mcp-app-host/connectToHost.ts | pilot/widget.ts | Initial host theme and subsequent host context updates; Supervisor additionally applies SDK host style/font variables |

## Independent captures

`scripts/fixtures/support-controls.json` contains computed browser measurements captured from the actual static Storybook `app-components-button--all-variants-and-sizes` on port 18767, separately from Supervisor. Both light and dark themes were selected using Storybook globals. Primary and secondary small icon-leading buttons were measured at rest, after pointer hover, during real pointerdown (`:active` asserted), after keyboard Tab focus, and disabled. Hover/focus captures waited 350ms for reference transitions. Pressed endpoints were recaptured with transitions disabled before pointer click, so the synchronous pointerdown measurement cannot capture an intermediate shadow. Keycaps were measured from the same real Button variants, including disabled shortcuts. Tests compare selected measured properties, not screenshots or constants derived from Supervisor.

This source revision assigns equal values to separate primary hover and active shadow tokens. The independent captures confirm this; tests assert both states rather than inventing a distinction. Secondary active elevation is measured separately. Disabled dark keycap values reflect the actual component's dark selector precedence and known-solid text override.

`scripts/fixtures/support-composer.json` was captured at 360/640 in both themes from an isolated DOM fixture importing the **actual** support composer and theme CSS through Vanilla Extract/Vite. It is not a reimplementation of those styles and is not the entire React composer. Reproduce the reference build locally:

```
node scripts/build-support-composer-reference.mjs /absolute/support-app /absolute/temporary-output
```

The fixture entry lives in `scripts/fixtures/support-composer/main.ts`. The build was reproduced successfully with identical asset names `main-HKY46P6u.css` and `main-BMimLIcg.js`. Compiled private assets stay outside this repository. Open its index with `?theme=light` or `?theme=dark`; measure main/textarea/toolbar, focus textarea, enter multiline text, then Tab to the toolbar. Reference screenshots remain local in browser-artifacts: `browser-screenshot-localhost-mx7z5kj6-b838f00b.png`, `mx7z5kvi-468f5db3.png`, `mx7z5l9t-e162b4b7.png`, `mx7z5lms-9db60562.png` (360 light/dark, 640 light/dark).

## Production regression gates

`npm test` includes `scripts/ui-rendered.test.mjs`. It loads actual `buildWidget()` output via real AppBridge/PostMessageTransport with deterministic synthetic modules, source previews and notes capability metadata. Missing main[data-modules], CSS, loaded Inter, viewport metadata, shared action classes or theme updates fail. The comparison gate rejects a deliberately rendered 9px button radius.

The four width/theme cases compare primary/secondary state chrome, keycap states, composer insets/elevation/focus and sizing to the independent captures. Keyboard toolbar focus keeps multiline height; pending save disables duplicate submission and keeps button width; failure retains the draft. Additional cases cover coarse-pointer targets and source bounds, grading/selection/retry/reconciliation controls, and upload picker activation, pending, server failure, synthetic drop/retry, duplicate-drop suppression, saved source and staged-Send guidance at 360/640 in both themes.

The picker test observes a real browser filechooser event and supplies bytes through automation; it does not claim interaction with the OS picker. The drop uses a synthetic DataTransfer, not native OS dragging. Note selection uses a deterministic DOM Range. Network responses are fixtures; native Claude delivery is not inferred from AppBridge receipt.

Capture synthetic screenshots and measurements with:

```
SUPERVISOR_UI_EVIDENCE=/tmp/supervisor-ui-evidence npm test
```

Screenshots/measurements from the implementation are committed under `docs/ui-evidence`. Rendered comparison found and fixed primary styling only appearing after first Save, upload's hidden button being overridden by display:flex, lost shared button classes, and the outer host's missing mobile viewport.

## Persistence verification and adaptations

The full suite was run against disposable PostgreSQL 15 at localhost:18769 after applying sql/search-knowledge.sql and sql/notes.sql. `SUPERVISOR_SEARCH_TEST_URL=postgresql://127.0.0.1:18769/postgres npm test` includes database-backed note raw anchors, read-state, concurrent retries, saved grading and learner isolation. This is local database evidence, not production data testing.

Direct React component reuse would import support-app's application dependency graph. All widget action consumers instead share one DOM constructor and stylesheet. Bundled Inter remains the existing open-license Fontsource font; host fonts may override it. Original SVG geometry remains an explicit adaptation because private icon redistribution permission is not established. Citation markers keep their compact reference-number presentation; coarse pointers use 44px targets. Learning grading is Supervisor-specific and has no support-app grading counterpart. Native Claude acceptance and exact private icon/font artwork parity remain outside the harness claim; no deployment or merge is authorized by these results.

Latest validation: 33 tests passed, zero failures/skips with the disposable database; production build passed. Native Claude acceptance remains pending separately.

## Composer reference correction
The original fixture omitted support-app reset/base CSS and used browser-default textarea typography. The corrected builder imports both and declares the local support Inter font. Run `node scripts/capture-support-composer-reference.mjs /absolute/temporary-output /absolute/support-app` after building to capture dimensions with explicit font loading. Five fixed lines measure 101px at both widths and themes; the widget compares this height and font size/line height directly, in addition to toolbar-focus retention. Temporary compiled assets and private fonts are not committed. Earlier 93.5px captures are superseded.

Array-answer controls adapt the actual `ui/Checkbox/Checkbox.css.ts` medium emphasize-checked geometry (18px, 4px radius) to a whole-row accessible checkbox. The existing shared action constructor supplies Submit. Loading preserves button content geometry with zero content opacity, a centered 14px spinner, 2px top-only border and 650ms ease-in-out rotation, based on `ui/Spinner/Spinner.css.ts`. Reduced motion deliberately stops rotation. These are inspected source adaptations, not a new measured private-asset parity claim.

2026-12-07 live-reference refresh and written-practice audit: see [practice-ui-audit.md](practice-ui-audit.md). Composer typography recaptured at `1c86b145b4ce5b9ccbb0e5da567f1d55ccc0293e`; referenced control/theme/reset sources remain unchanged from the earlier independent captures.
