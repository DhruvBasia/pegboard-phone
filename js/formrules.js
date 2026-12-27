// What a form asks for: reading it out of the form's own words, and checking finished files against it.
// Nothing here touches the page or a file, so it's the same in the phone app and the Windows app.

export const KINDS = {
  photo: { name: 'Photo', icon: 'user-round' },
  signature: { name: 'Signature', icon: 'signature' },
  thumb: { name: 'Thumb impression', icon: 'fingerprint' },
  writing: { name: 'Handwritten declaration', icon: 'pen-line' },
  document: { name: 'Document', icon: 'file-text' },
};
export const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * One thing a form asks for. `size` is how its dimensions are set: 'px' exactly w by h, 'cm' the same at `dpi`,
 * 'range' both sides between lo and hi pixels, or 'any'. min and max are in KB, and 0 means no limit.
 */
export const blank = (kind, more = {}) => ({ id: newId(), kind, name: KINDS[kind].name, size: 'any', w: 0, h: 0, dpi: 200, lo: 0, hi: 0, min: 0, max: 0, each: false, type: kind === 'document' ? 'pdf' : 'jpg', ...more });

/** The exact size in pixels, or null when the form leaves it open. */
export const pixels = r => r.size === 'px' ? [r.w, r.h] : r.size === 'cm' ? [Math.round(r.w / 2.54 * r.dpi), Math.round(r.h / 2.54 * r.dpi)] : null;

/** The bytes a file may have. Counts a largest KB as 1000 and a smallest as 1024, so it passes whichever way a site counts. */
export function bounds(r, pages = 1) {
  const hi = r.max ? r.max * 1000 * (r.each ? pages : 1) : Infinity;
  return [r.min ? Math.min(r.min * 1024 + 60, Math.max(r.min * 1000, hi - 200)) : 0, hi];
}

const kb = n => n >= 1000 && n % 100 === 0 ? `${n / 1000} MB` : `${n} KB`;
export function describe(r) {
  const n = x => String(Math.round(x * 100) / 100), parts = [];
  if (r.size === 'px') parts.push(`${r.w} × ${r.h} pixels`); else if (r.size === 'cm') parts.push(`${n(r.w)} × ${n(r.h)} cm`); else if (r.size === 'range') parts.push(`${r.lo} to ${r.hi} pixels a side`);
  if (r.min && r.max) parts.push(r.max < 1000 ? `${r.min} to ${r.max} KB` : `${kb(r.min)} to ${kb(r.max)}`); else if (r.max) parts.push(`up to ${kb(r.max)}`); else if (r.min) parts.push(`at least ${kb(r.min)}`);
  if (r.each && r.max) parts[parts.length - 1] += ' a page';
  if (!parts.length) parts.push('Any size');
  parts.push(r.type.toUpperCase());
  return parts.join(', ');
}

/** What's wrong with a finished file, as short sentences. An empty list means it fits. */
export function check(r, { w, h, bytes, type, pages = 1 }) {
  const wrong = [], want = pixels(r);
  if (type !== r.type) wrong.push(`It should be a ${r.type.toUpperCase()}.`);
  if (r.type !== 'pdf') {
    if (want && (w !== want[0] || h !== want[1])) wrong.push(`It’s ${w} × ${h} pixels instead of ${want[0]} × ${want[1]}.`);
    if (r.size === 'range' && (Math.min(w, h) < r.lo || Math.max(w, h) > r.hi)) wrong.push(`It’s ${w} × ${h} pixels, outside ${r.lo} to ${r.hi}.`);
  }
  if (r.max && bytes > bounds(r, pages)[1]) wrong.push(`It’s over ${kb(r.max)}.`);
  if (r.min && bytes < r.min * 1000) wrong.push(`It’s under ${kb(r.min)}.`);
  return wrong;
}

/** Fixes or explains numbers typed by hand. Returns a sentence, or '' when the rule makes sense. */
export function problemWith(r) {
  if (!r.name.trim()) return 'Give it a name, like Photo.';
  const want = pixels(r);
  if (want && r.type !== 'pdf' && !(want[0] >= 10 && want[1] >= 10 && want[0] <= 8000 && want[1] <= 8000)) return r.size === 'cm' ? 'Type the width and height in centimetres.' : 'Type the width and height, from 10 to 8000 pixels.';
  if (r.size === 'range' && r.type !== 'pdf' && !(r.lo >= 10 && r.hi <= 8000 && r.lo < r.hi)) return 'Type the smallest and largest side in pixels.';
  if (r.max && r.max < 2) return 'The largest size should be at least 2 KB.';
  if (r.min && r.max && r.min >= r.max) return 'The smallest size has to be less than the largest.';
  return '';
}

// ------------------------------------------------------------ ready-made examples

const ex = (id, name, from, items) => ({ id, name, from, items });
export const EXAMPLES = [
  ex('bank', 'Bank exam', 'a Punjab & Sind Bank notice from 2024, in the usual IBPS style', [
    ['photo', { size: 'px', w: 200, h: 230, min: 20, max: 50 }], ['signature', { size: 'px', w: 140, h: 60, min: 10, max: 20 }],
    ['thumb', { size: 'px', w: 240, h: 240, min: 20, max: 50 }], ['writing', { size: 'px', w: 800, h: 400, min: 50, max: 100 }]]),
  ex('pan', 'PAN card', 'Protean’s page for online PAN applications', [
    ['photo', { size: 'cm', w: 2.5, h: 3.5, max: 20 }], ['signature', { size: 'cm', w: 4.5, h: 2, max: 10 }], ['document', { name: 'Supporting documents', max: 300, each: true }]]),
  ex('passport', 'Indian passport', 'Indian embassy guidance from April 2026', [
    ['photo', { size: 'px', w: 630, h: 810, max: 200 }], ['signature', { max: 100 }]]),
];
export const fromExample = e => ({ id: newId(), name: e.name, from: `These rules come from ${e.from}. Forms change, so check them against yours.`, items: e.items.map(([kind, more]) => blank(kind, more)) });

// ------------------------------------------------------------ reading a form's own words

const PAPER = [
  /(?:class\s*)?\b(?:10|12|x|xii)(?:\s*th)?\b\s*(?:class|std\.?|standard)?\s*(?:pass(?:ing)?\s*)?(?:mark\s?-?sheets?|certificates?)(?:\s*(?:\/|or|and)\s*(?:mark\s?-?sheets?|certificates?))?/,
  /\b(?:caste|category|income|domicile|birth|ews|obc(?:-ncl)?|sc\s*\/\s*st|degree|diploma|pwd|pwbd|disability|experience|character|migration|transfer|nationality|residence|qualification|educational?)(?:\s*\/\s*[a-z]+)*\s*certificates?/,
  /\bmark\s?-?sheets?/, /\b(?:photo\s*)?(?:id|identity|address|age|dob|date of birth)\s*(?:cards?|proofs?)/, /\baadhaa?r(?:\s*card)?/, /\bpan\s*card/, /\b(?:resume|curriculum vitae|bio-?data)\b/,
  /\b(?:supporting\s*)?documents?\b/, /\bcertificates?\b/,
];
const SUBJECTS = [
  ['thumb', /\b(?:(?:left|right)\s*(?:hand\s*)?)?thumb(?:\s*-?\s*(?:impressions?|prints?))?|\blti\b/], ['writing', /\b(?:hand\s?-?written\s+)?declaration|\bhand\s?-?written\s+(?:note|text|statement|undertaking)/],
  ...PAPER.map(p => ['document', p]), ['signature', /\bsignatures?/], ['photo', /\b(?:photographs?|photos?)\b/],
];
const U = '(px|pixels?|cms?|centimet(?:er|re)s?|mm|inch(?:es)?)';
const SIDE = '(?:\\s*\\(?\\s*(width|wide|height|high|length|breadth|w|h)\\b\\s*\\)?)?';
const num = '(\\d+(?:\\.\\d+)?)';
const BY = new RegExp(`${num}\\s*${U}?\\.?${SIDE}\\s*x\\s*${num}\\s*${U}?\\.?${SIDE}(?:\\s*\\(?\\s*(width|height|w|h)\\s*x\\s*(?:width|height|w|h)\\b\\s*\\)?)?`, 'g');
const RANGE = new RegExp(`${num}\\s*(kb|mb)?\\s*(?:-|to|and|upto|&)\\s*${num}\\s*(kb|mb)\\b`, 'g');
const ONE = new RegExp(`${num}\\s*(kb|mb)\\b`, 'g');
const SPAN = new RegExp('(\\d{2,5})\\s*(?:px|pixels?)?\\s*(?:-|to|and)\\s*(\\d{2,5})\\s*(?:px|pixels?)', 'g');
const tall = s => /^(h|height|high)$/.test(s || '');

const plain = text => text.toLowerCase().replace(/\u00a0/g, ' ').replace(/[‐-―−]/g, '-').replace(/[×✕✖⨯]/g, 'x').replace(/(\d|\bcm|\bpx|pixels?|width|height|\bw)\s*\*\s*(?=\d|height|width|h\b)/g, '$1 x ')
  .replace(/kilo\s?-?bytes?|\bkbs\b|k\.b\.?/g, 'kb').replace(/mega\s?-?bytes?|\bmbs\b|m\.b\.?/g, 'mb').replace(/(\d)\s*(kb|mb)s\b/g, '$1 $2').replace(/(\d)\s*k\b(?!\w)/g, '$1 kb').replace(/(\d),(?=\d{3}\b)/g, '$1');

/** Whether a size next to words like "not more than" is the smallest or the largest allowed. */
function limitOf(before, after) {
  if (/^[\s(]{0,3}(?:max|or less|or below|or smaller)/.test(after)) return 'max';
  if (/^[\s(]{0,3}(?:min|or more|or above)/.test(after)) return 'min';
  const all = [...before.matchAll(/\b(min(?:imum)?|at\s?least|max(?:imum)?|up\s?to|within|exceed\w*|under|below|less|smaller|lower|more|greater|larger|bigger|above|over)\b/g)], last = all.at(-1);
  if (!last || before.length - last.index > 60) return '';
  const word = last[1], lead = before.slice(Math.max(0, last.index - 22), last.index), not = /\b(?:not|no|never|cannot|n['’]t)\b/.test(lead);
  if (/^min|^at/.test(word)) return 'min';
  if (/^max|^up|^within|^exceed/.test(word)) return 'max';
  const more = /more|greater|larger|bigger|above|over/.test(word);
  if (more && /\b(?:if|in case|when)\b/.test(before)) return 'max'; // "if it is more than 50 KB, reduce it"
  if (more && !not && /\bnot\b[^.]*\bless\b/.test(before) && /\b(?:or|nor)\b/.test(lead)) return 'max'; // "not be less than 10 KB or more than 200 KB"
  return more === not ? 'max' : 'min';
}

/** Every size in a stretch of text, with where it is. Each piece of text is read once. */
function sizesIn(line) {
  const found = [];
  let rest = line;
  const take = (pattern, use) => { rest = rest.replace(pattern, (whole, ...m) => { const at = m.at(-2), got = use(m, at, whole); if (!got) return whole; found.push({ at, end: at + whole.length, ...got }); return ' '.repeat(whole.length); }); };
  const amount = (n, unit) => Math.round(Number(n) * (unit === 'mb' ? 1000 : 1) * 10) / 10;
  take(BY, ([a, ua, sa, b, ub, sb, order], at) => {
    let w = Number(a), h = Number(b), unit = ub || ua || (Math.min(w, h) >= 40 ? 'px' : 'cm');
    const lead = /\b(height|width|h|w)\s*x\s*(?:height|width|h|w)\b\W*$/.exec(line.slice(0, at))?.[1], said = Boolean(sa || sb || order || lead);
    if (tall(sa) || (sa === 'length' && /^(w|width|wide|breadth)$/.test(sb || '')) || (!sa && /^(w|width|wide|breadth)$/.test(sb || '')) || tall(order) || (!order && !sa && !sb && tall(lead))) [w, h] = [h, w];
    const mm = /^mm/.test(unit), inch = /^in/.test(unit);
    if (mm) { w /= 10; h /= 10; } else if (inch) { w *= 2.54; h *= 2.54; }
    const limit = /\b(min|max)(?:imum)?\b[^.\d]{0,30}$/.exec(line.slice(0, at))?.[1];
    return { what: 'by', w, h, unit: /^p/.test(unit) ? 'px' : 'cm', said, limit };
  });
  take(RANGE, ([a, ua, b, ub]) => ({ what: 'kb', min: amount(a, ua || ub), max: amount(b, ub) }));
  take(SPAN, ([a, b]) => Number(a) < Number(b) ? { what: 'span', lo: Number(a), hi: Number(b) } : null);
  take(ONE, ([a, u], at, whole) => ({ what: 'one', limit: limitOf(line.slice(0, at), line.slice(at + whole.length, at + whole.length + 14)), value: amount(a, u) }));
  for (const f of found) if ((f.what === 'kb' || f.what === 'one') && /^\W{0,3}(?:per|each|a)?\s*\/?\s*(?:per\s*)?page\b/.test(line.slice(f.end))) f.each = true;
  for (const m of rest.matchAll(new RegExp(`\\b(width|height)\\b[^\\d.;]{0,16}${num}\\s*${U}`, 'g'))) found.push({ at: m.index, end: m.index + m[0].length, what: 'side', side: m[1], value: Number(m[2]), unit: m[3] });
  if (!found.some(f => f.what === 'side')) for (const m of rest.matchAll(new RegExp(`${num}\\s*${U}\\s*\\(?(?:in\\s*)?(width|wide|height|high)\\b`, 'g'))) found.push({ at: m.index, end: m.index + m[0].length, what: 'side', side: tall(m[3]) ? 'height' : 'width', value: Number(m[1]), unit: m[2] });
  const dpi = /(\d{2,4})\s*(?:dpi|ppi)\b|\b(?:dpi|ppi)\D{0,14}(\d{2,4})/.exec(line);
  if (dpi) found.push({ at: dpi.index, end: dpi.index + dpi[0].length, what: 'dpi', value: Number(dpi[1] || dpi[2]) });
  for (const m of line.matchAll(/\b(jpe?g|png|pdf)\b/g)) found.push({ at: m.index, end: m.index + m[0].length, what: 'type', value: m[1].replace('jpeg', 'jpg') });
  return found.sort((a, b) => a.at - b.at);
}

function subjectsIn(line) {
  const all = [];
  for (const [kind, pattern] of SUBJECTS) for (const m of line.matchAll(new RegExp(pattern, 'g'))) all.push({ kind, at: m.index, end: m.index + m[0].length, words: m[0].trim() });
  all.sort((a, b) => a.at - b.at || b.end - a.end);
  return all.filter((s, i) => !all.slice(0, i).some(p => p.end > s.at && !(p.dropped)) || (s.dropped = true) && false);
}

const title = words => { const t = words.replace(/\s+/g, ' ').replace(/^documents?$/, 'document').replace(/\b(obc|ews|sc|st|pwd|pwbd|pan|id|dob|x|xii)\b/g, s => s.toUpperCase()); return t[0].toUpperCase() + t.slice(1); };

/** Turns the words of a form's instructions into the things it asks for. Whatever it can't tell is left open. */
export function readRules(text) {
  const items = new Map(), sorted = [];
  const get = s => {
    const key = s.kind === 'document' ? `document ${s.words.replace(/s\b/g, '')}` : s.kind;
    if (!items.has(key)) items.set(key, { kind: s.kind, name: s.kind === 'document' ? title(s.words) : KINDS[s.kind].name, facts: [] });
    return items.get(key).facts;
  };
  let now = null;
  // A sentence ends at a line break or a full stop, but not inside a number like 3.5.
  for (const line of plain(text).split(/\n|\.(?=\s+[a-z(•*]{2})(?<!\b(?:max|min|approx|no|i\.e|e\.g|cms?|px)\.)|[;•●▪]/).map(l => l.trim()).filter(Boolean)) {
    const subjects = subjectsIn(line), sizes = sizesIn(line), real = sizes.filter(s => s.what !== 'type');
    const kbs = sizes.filter(s => s.what === 'kb'), kinds = [...new Map(subjects.map(s => [s.words, s])).values()];
    const inTurn = /respectively/.test(line) && kbs.length > 1 && kbs.length === kinds.length;
    let last = null;
    for (const s of sizes) {
      const next = subjects.find(k => k.at >= s.end), prev = subjects.filter(k => k.end <= s.at).at(-1);
      let owner = prev || next || now;
      if (next && /^\W*(?:for|of|in case of)\W+(?:the\s+|your\s+|candidate'?s?\s+)*$/.test(line.slice(s.end, next.at)) && s.what !== 'type') owner = next;
      if (inTurn && s.what === 'kb') owner = kinds[kbs.indexOf(s)];
      if (s.what === 'type' && subjects.length > 1 && !real.length) { subjects.forEach(k => sorted.push([k, s])); continue; }
      if (owner) { sorted.push([owner, s]); last = owner; }
    }
    const heading = subjects.find(s => s.at < 45);
    if (last && subjects.includes(last)) now = subjects.filter(s => s.at <= Math.max(last.at, real.at(-1)?.at ?? 0)).at(-1) || last; else if (heading) now = heading;
  }
  for (const [owner, fact] of sorted) get(owner).push(fact);

  const made = [];
  for (const { kind, name, facts } of items.values()) {
    const r = blank(kind, { name }), of = what => facts.filter(f => f.what === what);
    r.dpi = of('dpi')[0]?.value || 200;
    const by = of('by'), px = by.filter(b => b.unit === 'px'), low = px.find(b => b.limit === 'min'), high = px.find(b => b.limit === 'max'), side = n => of('side').find(s => s.side === n);
    if (low && high && low !== high) Object.assign(r, { size: 'range', lo: Math.max(low.w, low.h), hi: Math.min(high.w, high.h) });
    else if (by.length) {
      const b = px[0] || by[0];
      let { w, h } = b;
      // Forms often give a photo as 4.5 × 3.5 cm without saying that's height first.
      if (!b.said && ((kind === 'photo' && w > h) || (kind === 'signature' && h > w))) [w, h] = [h, w];
      Object.assign(r, { size: b.unit, w: b.unit === 'px' ? Math.round(w) : Math.round(w * 100) / 100, h: b.unit === 'px' ? Math.round(h) : Math.round(h * 100) / 100 });
    } else if (side('width') && side('height')) {
      const unit = side('width').unit, k = /^mm/.test(unit) ? .1 : /^in/.test(unit) ? 2.54 : 1;
      Object.assign(r, { size: /^p/.test(unit) ? 'px' : 'cm', w: side('width').value * k, h: side('height').value * k });
    } else if (of('span')[0]) Object.assign(r, { size: 'range', lo: of('span')[0].lo, hi: of('span')[0].hi });
    const range = of('kb')[0], ones = of('one');
    if (range) { r.min = Math.min(range.min, range.max); r.max = Math.max(range.min, range.max); } else {
      r.max = ones.find(o => o.limit === 'max')?.value || 0;
      r.min = ones.find(o => o.limit === 'min')?.value || 0;
      const bare = ones.filter(o => !o.limit).map(o => o.value).sort((a, b) => a - b);
      if (!r.max && bare.length) r.max = bare.pop();
      if (!r.min && bare.length && bare[0] < r.max) r.min = bare[0];
      if (r.min && r.max && r.min >= r.max) r.min = 0;
    }
    if (kind !== 'document' && r.min < 1) r.min = 0;
    r.each = [...of('kb'), ...ones].some(o => o.each) && kind === 'document';
    const types = of('type').map(t => t.value);
    if (kind === 'document') r.type = !types.length || types.includes('pdf') ? 'pdf' : types[0]; else r.type = types.includes('jpg') || !types.includes('png') ? 'jpg' : 'png';
    if (r.type === 'pdf') r.size = 'any';
    if (r.size !== 'any' || r.max || r.min) made.push(r);
  }
  // "Documents" as a general word, next to certificates that are named, is only the heading above them.
  const named = made.filter(r => r.kind === 'document' && !/^(document|certificate)s?$/i.test(r.name));
  const order = Object.keys(KINDS);
  return made.filter(r => !(named.length && /^(document|certificate)s?$/i.test(r.name) && named.some(n => n.max === r.max))).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
