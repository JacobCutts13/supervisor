import { tutoringInstructions } from "./tutoring.js";
import {
  createMcpHandler,
  ProtocolError,
  Server,
} from "@modelcontextprotocol/server";
import type { Tool, CallToolResult } from "@modelcontextprotocol/server";
import {
  SKILLS_EXTENSION_ID,
  SKILLS_GET_METHOD,
  SKILLS_LIST_METHOD,
} from "@modelcontextprotocol/server/ext/skills";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { files, transfer, uploadName, uploadTool } from "./transfer.js";
import { loadStudySkill, studySkillUri } from "./study-skill.js";

export function modernHandler(
  legacy: McpServer,
  userId: string,
  key: string,
  origin: string,
) {
  const client = new Client({ name: "Supervisor", version: "0.1.0" });
  async function connect() {
    const [local, remote] = InMemoryTransport.createLinkedPair();
    await legacy.connect(remote);
    await client.connect(local);
    return client;
  }
  const handler = createMcpHandler(
    () => {
      const server = new Server(
        { name: "Supervisor", title: "Supervisor", version: "0.1.0" },
        {
          instructions: tutoringInstructions + " The study skill is available at " + studySkillUri + ".",
          capabilities: {
            tools: {},
            resources: {},
            extensions: { [files]: { upload: {} }, [SKILLS_EXTENSION_ID]: {} },
          },
        },
      );
      server.setRequestHandler(
        SKILLS_LIST_METHOD,
        { params: z.object({ cursor: z.string().optional() }) },
        async ({ cursor }) => {
          if (cursor !== undefined) throw new ProtocolError(-32602, "Unknown skills cursor");
          const { skill } = await loadStudySkill();
          return { skills: [skill], ttlMs: 0, cacheScope: "private" };
        },
      );
      server.setRequestHandler(
        SKILLS_GET_METHOD,
        { params: z.object({ uri: z.string() }) },
        async ({ uri }) => {
          if (uri !== studySkillUri) throw new ProtocolError(-32602, "Unknown skill");
          const { skill } = await loadStudySkill();
          return { skill, ttlMs: 0, cacheScope: "private" };
        },
      );
      server.setRequestHandler("tools/list", async () => {
        const { tools } = await (await connect()).listTools();
        return {
          tools: tools.map((tool) =>
            tool.name === uploadName ? { ...uploadTool, _meta: tool._meta } : tool,
          ) as Tool[],
          ttlMs: 0,
          cacheScope: "private",
        };
      });
      server.setRequestHandler("tools/call", async ({ params }, ctx) => {
        if (params.name === uploadName && params.arguments?.file === null) {
          const { file: _file, ...otherArguments } = params.arguments;
          params = { ...params, arguments: otherArguments };
        }
        if (params.name === uploadName && Object.keys(params.arguments ?? {}).length > 0) {
          const caps = z
            .object({ extensions: z.record(z.string(), z.unknown()) })
            .safeParse(
              (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[
                "io.modelcontextprotocol/clientCapabilities"
              ],
            );
          return transfer(
            userId,
            key,
            origin,
            params.arguments,
            caps.success ? caps.data.extensions[files] : undefined,
            ctx.mcpReq.requestState(),
          );
        }
        if (ctx.mcpReq.requestState() !== undefined)
          throw new ProtocolError(
            -32602,
            "Invalid upload retry for this tool.",
          );
        return {
          ...((await (await connect()).callTool(params)) as CallToolResult),
          resultType: "complete",
        };
      });
      server.setRequestHandler("resources/list", async () => {
        const listing = await (await connect()).listResources();
        const { resource } = await loadStudySkill();
        return {
          ...listing,
          resources: [...listing.resources, resource],
          ttlMs: 0,
          cacheScope: "private",
        };
      });
      server.setRequestHandler("resources/templates/list", async () => ({
        ...(await (await connect()).listResourceTemplates()),
        ttlMs: 0,
        cacheScope: "private",
      }));
      server.setRequestHandler("resources/read", async ({ params }) => {
        if (params.uri === studySkillUri) {
          const { resource, text } = await loadStudySkill();
          return { contents: [{ ...resource, text }], ttlMs: 0, cacheScope: "private" };
        }
        if (params.uri.startsWith("skill:"))
          throw new ProtocolError(-32602, "Unknown skill resource");
        return (await connect()).readResource(params);
      });
      return server;
    },
    { legacy: "reject", responseMode: "json" },
  );
  return handler;
}
