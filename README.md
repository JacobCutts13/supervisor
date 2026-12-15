# Supervisor

Turn your agent into a Cambridge-style supervisor for any subject.

Bring your own material. Your agent asks questions, gives feedback on your answers, and adapts the next session to what you need to practise.

## Study in Claude Desktop

Install the [Supervisor desktop extension](https://supervisor-study.vercel.app/supervisor.mcpb), enter your personal study token, and enable it. In a new chat, ask **“Use Supervisor to teach me from a PDF.”** Open the private upload link, select your chapter, then tell Claude the upload is ready. Ask for a summary and a multiple-choice question. Answer inside the activity and open a source page to check the explanation.

In a fresh conversation, ask **“Use Supervisor to show my saved modules and teach me based on my last answer.”** Your original and progress are stored privately. The first release and its acceptance criteria are documented in [MVP.md](MVP.md).

## Standalone web prototype

The web prototype supports practice from a text-based PDF, Markdown, or plain-text chapter. Each missed question unlocks a fresh scenario on the same skill.

Chapter parsing, quiz validation and practice happen in the browser. For custom chapters the learner copies a request into their own Claude account and pastes the JSON reply. The app verifies that each cited passage appears in the chapter. Learners can share question feedback using their device share sheet or clipboard. Sessions last until the tab reloads.

## Develop

Use Node 22.12+ and run `npm ci` and `npm run dev`. The Vite development server opens the study room directly.

## Deploy

Deploy to Vercel with the included configuration. Set ROOM_INVITE to a random secret in the production environment. Open the root URL with ?invite= followed by that secret. The server exchanges it for a secure HTTP-only cookie and redirects to the room. Keep invitation URLs out of public issues.

## Sample

The original practice scenarios draw on the [AHRQ SBAR communication framework](https://www.ahrq.gov/teamstepps-program/curriculum/communication/tools/sbar.html). They are unofficial nursing study material.

MIT licensed.

## MCP in Claude Desktop

The [MCP setup guide](MCP.md) documents durable study sessions, the Claude Desktop extension, OAuth, and deployed verification.

## Local verification

Run `npm ci` and `npm test` with Node 22.12 or newer. The command type-checks the checkout and drives the Supervisor MCP tools with isolated in-memory storage. It needs no credentials. To run the same check before pushing, enable the checked-in hook with `git config --local core.hooksPath .githooks` in a checkout without an existing hook configuration. GitHub Actions runs the command on pushes and pull requests. The deployed storage, HTTP authentication, and widget checks use `npm run test:mcp` as described in MCP.md.

[Supervisor privacy notice](public/privacy.html) · [Operator account-deletion instructions](ACCOUNT-DELETION.md)
