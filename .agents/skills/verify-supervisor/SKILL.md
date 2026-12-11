---
name: verify-supervisor
description: Verify Supervisor source upload, module interactions and in-session completion when changing the Claude Desktop MCP experience.
---

## Launch

Use Node 22.12+ and run `npm ci`, `npx playwright-core install chromium --only-shell`, `npm test`, then `npm run build`. Local tests start disposable in-memory MCP sessions. For deployed verification the MCP endpoint is already running. The Chrome harnesses and packaged relay use fresh synthetic learners. The native Desktop session is shared, so coordinate its use.

## Doctor

Check that an unauthenticated POST to the intended endpoint returns 401. Run `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://supervisor-study.vercel.app/api/mcp`. Authenticated tool discovery is checked by the harness. Confirm the deployed revision before treating a pass as evidence for a local change.

## Drive

Use the [feature map](features/README.md) to select the user path affected by a change. The deployed tests require Chrome and the matching ignored .invite-signing-key. For a PDF attached in Claude, follow the simulated transfer and live acceptance steps in [Upload and reopen a PDF](features/sources.md). Run `npm run test:mvp` for file and module changes and `npm run test:pilot` for the tool removal checks and packaged relay. For host integration changes, also exercise the installed extension in a fresh Claude chat using PILOT.md. Report the native result separately.

## Evidence

Capture the command, revision, environment, exit status and observed behavior in the PR. For a local transcript use `set -o pipefail` and pipe the harness output to `tee /tmp/supervisor-verification.log`. Keep signed links and study tokens out of evidence. Tests check the rendered activity and read back persisted results through MCP.

## Cleanup

The harness closes its own Chrome instance and MCP clients. Synthetic learner records persist in private Blob storage. Leave the verification transcript intact.

## Maintenance

When a PR changes a learner-visible flow, update its feature entry and the behavioral test that proves it. Use maintain-verification-skill after changes to host integration or persistence and when the map and live results disagree.
