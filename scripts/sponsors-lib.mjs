// worker/src/sources.js
function normName(s) {
  return String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/\(uk\)/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\b(ltd|limited|plc|llp|llc|uk|the|group|holdings|t a|trading as)\b/g, " ").replace(/\s+/g, " ").trim();
}

// worker/src/sponsors.js
var CONTENT_API = "https://www.gov.uk/api/content/government/publications/register-of-licensed-sponsors-workers";
var REGISTER_PAGE = "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers";
function pickRegisterCsv(content) {
  const list = (content?.details?.attachments ?? []).filter((a) => {
    const text = `${a.title ?? ""} ${a.filename ?? ""} ${a.url ?? ""}`;
    return /\.csv$/i.test(a.url ?? a.filename ?? "") && /worker/i.test(text) && /temporary.?worker/i.test(text);
  });
  const dated = list.map((a) => {
    const m = `${a.filename ?? ""} ${a.url ?? ""}`.match(/(\d{4}-\d{2}-\d{2})/);
    return { url: a.url, date: m ? m[1] : (content.public_updated_at ?? "").slice(0, 10) || null, size: a.file_size ?? null };
  });
  dated.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return dated[0] ?? null;
}
function parseCsv(text) {
  const rows2 = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.length > 1 || row[0] !== "") rows2.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows2.push(row);
  }
  return rows2;
}
function splitTradingName(name) {
  const parts = String(name).split(/\s+(?:t\/a|t\.a\.|trading as)\s+/i);
  return { legal: parts[0].trim(), trading: parts.slice(1).join(" ").trim() || null };
}
function shardKey(n) {
  const k = String(n).replace(/[^a-z0-9]/g, "").slice(0, 3);
  return k.length === 3 ? k : (k + "___").slice(0, 3);
}
var clean = (s) => String(s ?? "").trim();
var county = (s) => /^not set$/i.test(clean(s)) ? "" : clean(s);
function buildShards(csvText) {
  const rows2 = parseCsv(csvText);
  const head = rows2.shift()?.map((h) => h.trim().toLowerCase()) ?? [];
  const col = (re, fallback) => {
    const i = head.findIndex((h) => re.test(h));
    return i >= 0 ? i : fallback;
  };
  const iName = col(/organi[sz]ation/, 0), iTown = col(/town|city/, 1), iCounty = col(/county/, 2), iType = col(/type|rating/, 3), iRoute = col(/route/, 4);
  const byKey = /* @__PURE__ */ new Map();
  for (const r of rows2) {
    const name = clean(r[iName]);
    if (!name) continue;
    const town = clean(r[iTown]);
    const { legal, trading } = splitTradingName(name);
    for (const variant of trading ? [legal, trading] : [legal]) {
      const n = normName(variant);
      if (!n) continue;
      const key = `${n}|${town.toLowerCase()}`;
      let e = byKey.get(key);
      if (!e) {
        e = [n, name, town, county(r[iCounty]), clean(r[iType]), []];
        byKey.set(key, e);
      }
      const route = clean(r[iRoute]);
      if (route && !e[5].includes(route)) e[5].push(route);
      if (/b rating/i.test(r[iType]) && !/b rating/i.test(e[4])) e[4] = clean(r[iType]);
    }
  }
  const shards = {};
  for (const e of byKey.values()) (shards[shardKey(e[0])] ??= []).push(e);
  for (const k of Object.keys(shards)) shards[k].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return { shards, count: byKey.size, rows: rows2.length };
}
var rows = [new Int32Array(64), new Int32Array(64), new Int32Array(64)];
function boundedDistance(a, b, max) {
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (rows[0].length < lb + 1) rows = [0, 1, 2].map(() => new Int32Array(lb + 1));
  const BIG = max + 1;
  let pp = rows[0], prev = rows[1], cur = rows[2];
  for (let j = 0; j <= lb; j++) prev[j] = j <= max ? j : BIG;
  for (let i = 1; i <= la; i++) {
    const from = Math.max(1, i - max), to = Math.min(lb, i + max);
    cur[0] = i <= max ? i : BIG;
    if (from > 1) cur[from - 1] = BIG;
    let rowMin = cur[0];
    const ai = a.charCodeAt(i - 1);
    for (let j = from; j <= to; j++) {
      const bj = b.charCodeAt(j - 1);
      let v = prev[j - 1] + (ai === bj ? 0 : 1);
      const up = (j <= i - 1 + max ? prev[j] : BIG) + 1;
      if (up < v) v = up;
      const left = cur[j - 1] + 1;
      if (left < v) v = left;
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === bj && pp[j - 2] + 1 < v) v = pp[j - 2] + 1;
      cur[j] = v > BIG ? BIG : v;
      if (v < rowMin) rowMin = v;
    }
    if (to < lb) cur[to + 1] = BIG;
    if (rowMin > max) return BIG;
    const t = pp;
    pp = prev;
    prev = cur;
    cur = t;
  }
  return Math.min(prev[lb], BIG);
}
var bag = new Int32Array(128);
function bagTooFar(a, b, max) {
  for (let i = 0; i < a.length; i++) bag[a.charCodeAt(i) & 127]++;
  for (let i = 0; i < b.length; i++) bag[b.charCodeAt(i) & 127]--;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    const c = a.charCodeAt(i) & 127;
    const v = bag[c];
    diff += v < 0 ? -v : v;
    bag[c] = 0;
  }
  for (let i = 0; i < b.length; i++) {
    const c = b.charCodeAt(i) & 127;
    const v = bag[c];
    diff += v < 0 ? -v : v;
    bag[c] = 0;
  }
  return diff > 2 * max;
}
function similarity(a, b, min = 0) {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (!longest) return 0;
  const max = min > 0 ? Math.floor(longest * (1 - min)) : longest;
  if (min > 0 && bagTooFar(a, b, max)) return 0;
  const d = boundedDistance(a, b, max);
  return d > max ? 0 : 1 - d / longest;
}
function tokenSubset(a, b) {
  const sa = a.indexOf(" "), sb = b.indexOf(" ");
  const fa = sa < 0 ? a.length : sa, fb = sb < 0 ? b.length : sb;
  if (fa !== fb || a.slice(0, fa) !== b.slice(0, fb)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const words = short.split(" ");
  if (words.length === 1 && words[0].length < 5) return false;
  const padded = ` ${long} `;
  return words.every((w) => padded.includes(` ${w} `));
}
var FUZZY_MIN = 0.9;
var townOf = (t) => normName(String(t ?? "").split(",")[0]);
function matchCompany(company, town, entries) {
  const n = normName(company);
  if (n.length < 2 || !entries?.length) return { status: "none" };
  const exact = entries.filter((e) => e[0] === n);
  if (exact.length) {
    const t = townOf(town);
    const sameTown = !t || exact.find((e) => townOf(e[2]) === t);
    return sameTown ? { status: "verified", entry: sameTown === true ? exact[0] : sameTown } : { status: "possible", entry: exact[0] };
  }
  let best = null;
  let bestScore = 0;
  const head = n.slice(0, 4);
  for (let i = lowerBound(entries, head); i < entries.length && entries[i][0].startsWith(head); i++) {
    const e = entries[i];
    const m = e[0];
    if (Math.abs(m.length - n.length) > Math.max(m.length, n.length) * (1 - FUZZY_MIN)) continue;
    const s = similarity(n, m, FUZZY_MIN);
    if (s > bestScore) {
      best = e;
      bestScore = s;
    }
  }
  if (bestScore >= FUZZY_MIN) return { status: "possible", entry: best, score: Math.round(bestScore * 100) / 100 };
  const longer = firstWithPrefix(entries, `${n} `);
  if (longer && tokenSubset(n, longer[0])) return { status: "possible", entry: longer, score: 0.9 };
  const words = n.split(" ");
  for (let k = words.length - 1; k >= 1; k--) {
    const shorter = exactEntry(entries, words.slice(0, k).join(" "));
    if (shorter && tokenSubset(n, shorter[0])) return { status: "possible", entry: shorter, score: 0.9 };
  }
  return { status: "none" };
}
function lowerBound(entries, key) {
  let lo = 0, hi = entries.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (entries[mid][0] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
var firstWithPrefix = (entries, prefix) => {
  const e = entries[lowerBound(entries, prefix)];
  return e && e[0].startsWith(prefix) ? e : null;
};
var exactEntry = (entries, name) => {
  const e = entries[lowerBound(entries, name)];
  return e && e[0] === name ? e : null;
};
function searchEntries(query, entries, max = 50) {
  const n = normName(query);
  if (n.length < 3) return [];
  const words = n.split(" ");
  const starts = [];
  const contains = [];
  for (const e of entries ?? []) {
    if (e[0].startsWith(n)) starts.push(e);
    else if (words.every((w) => e[0].includes(w))) contains.push(e);
    if (starts.length >= max) break;
  }
  return [...starts, ...contains].slice(0, max);
}
var toHit = (e) => ({ name: e[1], town: e[2], county: e[3], rating: e[4], routes: e[5] });
export {
  CONTENT_API,
  FUZZY_MIN,
  REGISTER_PAGE,
  bagTooFar,
  boundedDistance,
  buildShards,
  matchCompany,
  normName,
  parseCsv,
  pickRegisterCsv,
  searchEntries,
  shardKey,
  similarity,
  splitTradingName,
  toHit,
  tokenSubset
};
