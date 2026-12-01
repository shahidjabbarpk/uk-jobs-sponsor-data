// Daily (GitHub Actions, .github/workflows/sponsors.yml) - also works by hand: node scripts/build-sponsors.mjs
//   1. GOV.UK Content API -> newest "Worker and Temporary Worker" CSV (the URL changes with every upload)
//   2. same CSV as last time? stop (nothing to do)
//   3. download, parse, build small shards -> data/sponsors/<abc>.json + data/sponsors/meta.json
//   4. only files that really changed are written (git commits just those)
// No Cloudflare KV, so no KV write limits. The Worker reads the shards from this public repo (SPONSOR_DATA_URL).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { buildShards, CONTENT_API, pickRegisterCsv } from './sponsors-lib.mjs';

const OUT = new URL('../data/sponsors/', import.meta.url);
const UA = 'UKJobsApp-sponsor-register/1.0 (+https://itgreenservices.com)';
const force = process.argv.includes('--force');

async function get(url, as) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return as === 'json' ? r.json() : r.text();
}

const content = await get(CONTENT_API, 'json');
const pick = pickRegisterCsv(content);
if (!pick) throw new Error('No Worker and Temporary Worker CSV found on the GOV.UK page');

mkdirSync(OUT, { recursive: true });
const metaFile = new URL('meta.json', OUT);
const old = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : {};
if (!force && old.csvUrl === pick.url) {
  console.log(`register unchanged (${pick.date}) - nothing to do`);
  process.exit(0);
}

console.log(`downloading ${pick.url} (${pick.size ?? '?'} bytes)`);
const t0 = Date.now();
const { shards, count, rows } = buildShards(await get(pick.url, 'text'));
if (count < 1000) throw new Error(`only ${count} sponsors parsed - the CSV format may have changed; keeping the old data`);

let written = 0;
const keep = new Set(['meta.json']);
for (const [k, list] of Object.entries(shards)) {
  const file = `${k}.json`;
  keep.add(file);
  const body = JSON.stringify(list);
  const path = new URL(file, OUT);
  if (existsSync(path) && readFileSync(path, 'utf8') === body) continue;
  writeFileSync(path, body);
  written++;
}
let removed = 0;
for (const f of readdirSync(OUT)) if (!keep.has(f)) { rmSync(new URL(f, OUT)); removed++; }

writeFileSync(metaFile, JSON.stringify({
  csvUrl: pick.url, registerDate: pick.date, sponsors: count, csvRows: rows, shards: keep.size - 1,
  builtAt: new Date().toISOString(), licence: 'Open Government Licence v3.0', source: 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers',
}, null, 1));
console.log(`register ${pick.date}: ${rows} rows -> ${count} entries, ${keep.size - 1} shards (${written} changed, ${removed} removed) in ${Date.now() - t0} ms`);
