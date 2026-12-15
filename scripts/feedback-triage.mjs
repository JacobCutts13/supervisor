import postgres from 'postgres';
import { createHash } from 'node:crypto';
export function proposalDigest(p) { return createHash('sha256').update(JSON.stringify([p.repo,p.title,p.body])).digest('hex'); }
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// gh uses the operator's existing login. Never print credentials or raw API errors.
export function github(method, path, body) {
  try {
    return JSON.parse(execFileSync('gh', ['api', '--method', method, path, ...(body ? ['--input', '-'] : [])],
      { input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }));
  } catch { throw Error('GitHub request failed. Reconcile any publishing report before retrying.'); }
}
function proposal(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'body,repo,title' ||
      !/^[\w.-]+\/[\w.-]+$/.test(value.repo) || typeof value.title !== 'string' || !value.title.trim() || value.title.length > 200 ||
      typeof value.body !== 'string' || !value.body.trim() || value.body.length > 10000)
    throw Error('Proposal must contain repo (owner/name), title (1–200) and body (1–10000).');
  return value;
}
export async function triage(sql, action, id, value, api = github) {
  if (action === 'list') return sql`select id,reason,created_at,publication_state,issue_url from feedback order by created_at desc limit 100`;
  if (!/^[0-9a-f-]{36}$/i.test(id ?? '')) throw Error('Feedback UUID required.');
  if (action === 'show') return sql`select id,comment,reason,tool_name,module_id,proposal,publication_state,issue_url from feedback where id=${id}`;
  if (action === 'prepare') {
    const p = proposal(value);
    const rows = await sql`update feedback set proposal=${sql.json(p)},publication_state='prepared'
      where id=${id} and publication_state in ('untriaged','prepared') returning id,proposal`;
    if (!rows.length) throw Error('Report unavailable or publication already started.');
    return rows.map(row => ({ ...row, digest: proposalDigest(row.proposal) }));
  }
  if (action === 'link') {
    const match = /^https:\/\/github.com\/([\w.-]+\/[\w.-]+)\/issues\/([1-9][0-9]*)$/.exec(value ?? '');
    if (!match) throw Error('Expected GitHub issue URL.');
    const issue = await api('GET', `repos/${match[1]}/issues/${match[2]}`);
    if (issue.pull_request || issue.html_url !== value) throw Error('Not the requested issue.');
    return sql`update feedback set issue_url=${value},publication_state='published' where id=${id} returning id,issue_url`;
  }
  if (action !== 'publish') throw Error('Expected list|show|prepare|publish|link.');
  if (!/^[a-f0-9]{64}$/.test(value ?? '')) throw Error('Reviewed proposal digest required.');
  const [reviewed] = await sql`select proposal from feedback where id=${id}`;
  if (!reviewed?.proposal || proposalDigest(reviewed.proposal) !== value) throw Error('Proposal changed. Review it again before publishing.');
  // Commit intent before making the external call. An ambiguous result is NEVER automatically retried.
  const rows = await sql`update feedback set publication_state='publishing' where id=${id} and publication_state='prepared' and proposal=${sql.json(reviewed.proposal)} returning proposal`;
  if (!rows.length) {
    const [row] = await sql`select publication_state,issue_url from feedback where id=${id}`;
    if (row?.publication_state === 'published') return { issue_url: row.issue_url };
    throw Error('Publication unavailable or uncertain. Inspect GitHub and use link; do not recreate.');
  }
  const p = proposal(rows[0].proposal);
  const issue = await api('POST', `repos/${p.repo}/issues`, { title: p.title, body: `${p.body}\n\n<!-- supervisor-feedback:${id} -->` });
  if (typeof issue.html_url !== 'string' || !issue.html_url.startsWith(`https://github.com/${p.repo}/issues/`) || !/\/issues\/[1-9][0-9]*$/.test(issue.html_url))
    throw Error('Unexpected GitHub receipt. Reconcile manually.');
  return sql`update feedback set issue_url=${issue.html_url},publication_state='published' where id=${id} returning id,issue_url`;
}
async function main() {
  const [action,id,arg,approval] = process.argv.slice(2);
  if (action === 'publish' && approval !== '--reviewed-no-personal-data') throw Error('Review the prepared proposal, then pass its digest and --reviewed-no-personal-data.');
  if (approval && action !== 'publish') throw Error('Unexpected argument.');
  const value = action === 'prepare' ? JSON.parse(await readFile(arg,'utf8')) : arg;
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try { console.log(JSON.stringify(await triage(sql,action,id,value),null,2)); }
  finally { await sql.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
