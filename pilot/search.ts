import { documentChunks } from "./document-chunks.js";
import postgres from "postgres";
import { normalizeQuote } from "./source-pdf.js";
import type { ModuleLibrary } from "./modules.js";

let connection: ReturnType<typeof postgres> | undefined;
export function database() {
  if (!process.env.DATABASE_URL)
    throw Error("Configure DATABASE_URL for knowledge search.");
  return (connection ??= postgres(process.env.DATABASE_URL, {
    max: 2,
    idle_timeout: 10,
  }));
}

export async function searchKnowledge(
  userId: string,
  query: string,
  ids: string[] | undefined,
  read: (id: string) => Promise<{ title: string; pages: string[]; format?: "text" }>,
  library: ModuleLibrary | undefined,
  evidenceUrl: (id: string, page: number) => string,
) {
  const sql = database();
  const { table, column } = await documentChunks(sql);
  const indexed = await sql<{ source_id: string }[]>`
    select source_id from ${sql(table)} where ${sql(column)} = ${userId} and position = 0 and page_start is not null`;
  const ready = new Set(indexed.map((row) => row.source_id));
  const unavailableSourceIds: string[] = [];
  for (const id of ids ?? []) {
    if (ready.has(id)) continue;
    try {
      const { title, pages, format } = await read(id);
      const chunks = pages
        .flatMap((text, i) =>
          Array.from(text.matchAll(/.{1,800}(?:\s|$)|.{1,800}/gu), (part) => ({
            page_start: part.index,
            [column]: userId,
            source_id: id,
            page: format === "text" ? 0 : i + 1,
            title,
            text: part[0],
          })),
        )
        .map((chunk, position) => ({ ...chunk, position }));
      await sql.begin(async (tx) => {
        await tx`delete from ${tx(table)} where ${tx(column)} = ${userId} and source_id = ${id} and page_start is null`;
        for (let i = 0; i < chunks.length; i += 500)
          await tx`insert into ${tx(table)} ${tx(chunks.slice(i, i + 500))} on conflict do nothing`;
      });
    } catch {
      unavailableSourceIds.push(id);
    }
  }

  const hits = await sql<
    {
      source_id: string;
      page: number;
      title: string;
      text: string;
    }[]
  >`
    with hits as (
      select *,
        ts_rank(to_tsvector('english', text), q) as rank
      from ${sql(table)}, plainto_tsquery('english', ${query}) q
      where ${sql(column)} = ${userId} and (to_tsvector('english', text) @@ q
        or (position = 0 and to_tsvector('english', title) @@ q))
    ), numbered as (
      select *, row_number() over (partition by source_id order by rank desc, position) as n
      from hits
    ) select * from numbered where n <= 3 order by rank desc, source_id, position limit 30`;
  const sources = new Map<
    string,
    {
      knowledgeSourceId: string;
      title: string;
      passages: {
        anchor?: { type: "pdf"; page: number };
        snippet: string;
        url: string;
      }[];
    }
  >();
  for (const hit of hits) {
    const source = sources.get(hit.source_id) ?? {
      knowledgeSourceId: hit.source_id,
      title: hit.title,
      passages: [],
    };
    source.passages.push({
      ...(hit.page > 0 ? { anchor: { type: "pdf" as const, page: hit.page } } : {}),
      snippet: hit.text.trim(),
      url: evidenceUrl(hit.source_id, hit.page),
    });
    sources.set(hit.source_id, source);
  }
  const candidates = (library?.batches ?? []).flatMap((batch) => batch.modules);
  const attempted = new Set(
    library?.attempts.map((attempt) => attempt.moduleId),
  );
  const contents = candidates.map((m) => ({
    id: m.id,
    text:
      m.type === "summary"
        ? m.content.text
        : m.type === "visualizer" ? m.content.title + " " + m.content.description
        : m.type === "freeText" ? m.content.prompt : [
            m.content.prompt,
            ...m.content.choices,
            attempted.has(m.id) ? m.content.rationale : "",
          ].join(" "),
  }));
  const direct = await sql<{ id: string }[]>`
    select id from jsonb_to_recordset(${JSON.stringify(contents)}::text::jsonb) as m(id text, text text)
    where to_tsvector('english', text) @@ plainto_tsquery('english', ${query})`;
  const matches = new Set(direct.map((m) => m.id));
  const refs = candidates.flatMap((m) =>
    m.knowledgeSourceRefs
      .filter((ref) => ref.anchor || ref.snippet)
      .map((ref) => ({
        source_id: ref.knowledgeSourceId,
        page: ref.anchor?.page,
      })),
  );
  // Only cited pages need exact quote offsets. Keep display ranking independent.
  const chunks = refs.length
    ? await sql<
        {
          source_id: string;
          page: number;
          page_start: number;
          text: string;
          hit: boolean;
        }[]
      >`
    with refs as (
      select * from jsonb_to_recordset(${JSON.stringify(refs)}::text::jsonb)
        as r(source_id uuid, page integer)
    ), pages as (
      select distinct d.source_id, d.page from ${sql(table)} d
      join refs r on r.source_id = d.source_id and (r.page is null or r.page = d.page)
      where d.${sql(column)} = ${userId} and to_tsvector('english', d.text) @@ plainto_tsquery('english', ${query})
    )
    select d.source_id, d.page, d.page_start, d.text,
      to_tsvector('english', d.text) @@ plainto_tsquery('english', ${query}) as hit
    from ${sql(table)} d join pages using (source_id, page)
    where d.${sql(column)} = ${userId} and d.page_start is not null order by d.position`
    : [];
  const pages = new Map<
    string,
    { source: string; number: number; text: string; hits: [number, number][] }
  >();
  for (const chunk of chunks) {
    const key = chunk.source_id + "/" + chunk.page;
    const page = pages.get(key) ?? {
      source: chunk.source_id,
      number: chunk.page,
      text: "",
      hits: [],
    };
    page.text += chunk.text;
    if (chunk.hit)
      page.hits.push([
        chunk.page_start,
        chunk.page_start + chunk.text.trimEnd().length,
      ]);
    pages.set(key, page);
  }
  const modules = candidates
    .filter(
      (m) =>
        (m.type === "visualizer" && m.id === query) ||
        matches.has(m.id) ||
        m.knowledgeSourceRefs.some((ref) => {
          for (const page of pages.values()) {
            if (
              page.source !== ref.knowledgeSourceId ||
              (ref.anchor && page.number !== ref.anchor.page)
            )
              continue;
            if (!ref.snippet) return Boolean(ref.anchor);
            const quote = normalizeQuote(ref.snippet);
            if (!quote) continue;
            for (
              let i = page.text.indexOf(quote);
              i >= 0;
              i = page.text.indexOf(quote, i + 1)
            ) {
              if (
                page.hits.some(
                  ([start, end]) => i < end && i + quote.length > start,
                )
              )
                return true;
            }
          }
          return false;
        }),
    )
    .map(({ id, type, knowledgeSourceRefs, content }) => ({
      ...(type === "visualizer" && { content: id === query ? content : { title: content.title, description: content.description } }),
      id,
      type,
      knowledgeSourceRefs,
    }));
  return {
    notes: Array.from(await sql`
      select n.id, n.module_id as "moduleId", n.quote from notes n
      where n.user_id = ${userId} and (
        to_tsvector('english', n.quote) @@ plainto_tsquery('english', ${query})
        or exists (select 1 from note_messages m where m.user_id = n.user_id and m.note_id = n.id
          and to_tsvector('english', m.body) @@ plainto_tsquery('english', ${query})))
      order by n.module_id, n.id limit 30`),
    sources: [...sources.values()],
    modules,
    unavailableSourceIds,
    ...(ids === undefined ? { sourceListingUnavailable: true } : {}),
  };
}
