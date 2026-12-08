import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { get, put, issueSignedToken, presignUrl } from "@vercel/blob";
import { ProtocolError } from "@modelcontextprotocol/server";
import { z } from "zod";
import { sourceLink, type SourceGrant } from "./source-links.js";
import { maxPdfBytes } from "./source-pdf.js";
import { sourceStore } from "./source-store.js";

export const files = "io.modelcontextprotocol/files";
export const uploadName = "upload_knowledge_source";
const file = z
  .strictObject({
    id: z.string().min(1).max(128),
    name: z.string().optional(),
    mimeType: z.string(),
    size: z.number().int().nonnegative(),
    digest: z.strictObject({
      algorithm: z.literal("sha-256"),
      value: z.string(),
    }),
  })
  .meta({
    "x-mcp-file": { accept: ["application/pdf"], maxSize: maxPdfBytes },
  });
const args = z.strictObject({ file });
export const uploadTool = {
  name: uploadName,
  title: "Upload a knowledge source",
  description:
    "Uploads a text-based PDF of up to 16 MiB and 800 pages and returns its source ID. Without a file, returns a private browser upload link and a source ID.",
  annotations: {
    openWorldHint: false,
    title: "Upload a knowledge source",
    readOnlyHint: false,
    destructiveHint: true,
  },
  inputSchema: z.toJSONSchema(z.strictObject({ file: file.nullish() })),
};
function digest(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("base64url");
}
const stagingPath = (userId: string, id: string) => `staging/${userId}/${id}.pdf`;
export async function stageFile(grant: SourceGrant, bytes: Buffer) {
  if (
    grant.expected?.size !== bytes.length ||
    grant.expected.digest !== digest(bytes)
  )
    return false;
  await put(stagingPath(grant.userId, grant.id), bytes, {
    access: "private",
    addRandomSuffix: false,
    // The signed grant pins the bytes, so repeating this PUT is safe.
    allowOverwrite: true,
    ttlDays: 1,
    contentType: "application/pdf",
  });
  return true;
}
const invalid = () =>
  new ProtocolError(-32602, "Invalid upload request or expired retry.");
const failure = (text: string) => ({
  resultType: "complete" as const,
  isError: true,
  content: [{ type: "text" as const, text }],
});
export async function transfer(
  userId: string,
  key: string,
  origin: string,
  input: unknown,
  settings: unknown,
  state: unknown,
) {
  const parsed = args.safeParse(input);
  if (!parsed.success) throw invalid();
  const f = parsed.data.file;
  const binding = digest(
    JSON.stringify([
      uploadName,
      userId,
      f.id,
      f.name,
      f.mimeType,
      f.size,
      f.digest.value,
    ]),
  );
  const secret = createHash("sha256")
    .update("Supervisor requestState\0")
    .update(key)
    .digest();
  let id = randomUUID().toString();
  if (state !== undefined) {
    try {
      if (typeof state !== "string" || !/^[A-Za-z0-9_-]{1,1024}$/.test(state))
        throw invalid();
      const sealed = Buffer.from(state, "base64url");
      if (sealed.toString("base64url") !== state) throw invalid();
      const cipher = createDecipheriv(
        "aes-256-gcm",
        secret,
        sealed.subarray(0, 12),
      );
      cipher.setAuthTag(sealed.subarray(12, 28));
      const saved = JSON.parse(
        Buffer.concat([
          cipher.update(sealed.subarray(28)),
          cipher.final(),
        ]).toString(),
      );
      if (saved.binding !== binding || saved.expires <= Date.now())
        throw invalid();
      id = saved.id;
    } catch {
      throw invalid();
    }
  }
  if (!f.size) return failure("Choose a non-empty PDF.");
  if (
    !z
      .object({
        upload: z.record(z.string(), z.unknown()),
        revision: z.never().optional(),
      })
      .safeParse(settings).success
  )
    throw new ProtocolError(-32021, "This client must enable file uploads.", {
      requiredCapabilities: { extensions: { [files]: { upload: {} } } },
    });
  if (
    !["application/pdf", "application/octet-stream"].includes(f.mimeType) ||
    f.size > maxPdfBytes ||
    !/^[\w-]{43}$/.test(f.digest.value)
  )
    return failure(
      "Choose a text-based PDF under 16 MiB with a SHA-256 digest.",
    );
  if (state === undefined) {
    let url = sourceLink(origin, key, userId, id, "stage", {
      size: f.size,
      digest: f.digest.value,
    });
    if (f.size > 2 * 1024 * 1024) {
      const limits = { pathname: stagingPath(userId, id), validUntil: Date.now() + 30 * 60_000, maximumSizeInBytes: f.size, allowedContentTypes: ["application/pdf", "application/octet-stream"] };
      const token = await issueSignedToken({ ...limits, operations: ["put"] });
      url = (await presignUrl(token, { ...limits, operation: "put", access: "private", ttlDays: 1, addRandomSuffix: false, allowOverwrite: true })).presignedUrl;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, iv);
    const payload = Buffer.concat([
      cipher.update(
        JSON.stringify({ binding, id, expires: Date.now() + 3600000 }),
      ),
      cipher.final(),
    ]);
    return {
      resultType: "upload_required" as const,
      content: [],
      uploads: [
        {
          fileId: f.id,
          url,
          credentials: "omit" as const,
          headers: { "Content-Type": "application/octet-stream" },
        },
      ],
      requestState: Buffer.concat([iv, cipher.getAuthTag(), payload]).toString(
        "base64url",
      ),
    };
  }
  try {
    const staged = await get(stagingPath(userId, id), {
      access: "private",
      useCache: false,
    });
    if (staged?.statusCode !== 200)
      return failure("Send the PDF before finishing the upload.");
    const bytes = Buffer.from(await new Response(staged.stream).arrayBuffer());
    if (
      bytes.length !== f.size ||
      digest(bytes) !== f.digest.value ||
      !bytes.subarray(0, 1024).includes("%PDF-")
    )
      return failure("The uploaded bytes differ from the declared PDF.");
    const title =
      f.name?.split(/[\\/]/).pop()?.trim().slice(0, 160) || "Chapter.pdf";
    const saved = await sourceStore.saveFile(userId, id, title, bytes);
    const data = {
      knowledgeSourceId: id,
      title: saved.title,
      pageCount: saved.pageCount,
    };
    return {
      resultType: "complete" as const,
      structuredContent: data,
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
    };
  } catch {
    return failure(
      "Could not save the source. Check that it is a text-based PDF of up to 800 pages and retry.",
    );
  }
}
