import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRelay } from "./server.js";
async function main() {
  const remote = new Client({ name: "supervisor-desktop", version: "0.1.0" });
  await remote.connect(
    new StreamableHTTPClientTransport(
      new URL("https://supervisor-study.vercel.app/api/mcp"),
      {
        requestInit: {
          headers: { Authorization: "Bearer " + process.env.SUPERVISOR_TOKEN },
        },
      },
    ),
  );
  const server = createRelay(remote);
  await server.connect(new StdioServerTransport());
}
main().catch(() => {
  console.error(
    "Supervisor could not connect. Check the Supervisor token and internet connection.",
  );
  process.exitCode = 1;
});
