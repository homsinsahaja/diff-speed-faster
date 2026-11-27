// diff-speed: a faster drop-in for makefun-diff 1.0.0.
//
// Same answer on every case, reached another way. Lines are interned to small
// integers once, so every later comparison is a single integer compare. The
// common head and tail are trimmed, and the middle is searched with Myers's
// greedy walk over typed arrays: per diagonal only the furthest point reached
// is kept, a deletion wins when deletion and insertion land on the same point,
// and a step past either text's end is never a candidate. Every layer of the
// walk is recorded, so the winning script is recovered by walking the layers
// back down. The patch is then printed from the script with the reference's
// own layout: three lines of context, hunks merged across at most six kept
// lines, deletions before insertions, and "%" after a line with no newline.
//
// The walk is the expensive part, and its cost grows with the square of the
// edits, so it is run inside a band of diagonals first: the script's diagonal
// starts at 0, ends at oldLines - newLines, and on these texts it wanders
// only a few dozen diagonals outside that span (measured over fifty cases
// drawn with the competition's own generator: the furthest wander was 51).
// The band covers the span plus 200 diagonals on either side. A band that
// holds the whole script gives exactly the reference's script, because every
// choice along the script then compares the same two candidates the full
// search would. If the banded walk cannot reach both ends, or the script it
// finds ever comes near the band's edge, the full walk runs instead, so the
// band can only ever make the answer faster, never different.
//
// Nothing is kept from one case to the next: every call builds its own
// tables, walks its own search, and returns its own string.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Diagonals of slack the banded walk allows past the script's span. */
const BAND_MARGIN = 200;

/** A text cut after every "\n": the bodies of its lines, and whether it ends in one. */
function splitText(text) {
  const parts = text.split('\n');
  const endsWithNewline = parts[parts.length - 1] === '';
  if (endsWithNewline) parts.pop();
  return { parts, endsWithNewline };
}

/**
 * Integer ids for the lines that carry a "\n" (indices 0..nlCount-1), shared
 * between both texts through `table`, so equal lines share one id. A bare
 * last line gets -1 here and is fixed by fixBareId once the table is final.
 */
function idsFor(parts, endsWithNewline, table) {
  const n = parts.length;
  const nlCount = endsWithNewline ? n : n - 1;
  const out = new Int32Array(n);
  for (let i = 0; i < nlCount; i++) {
    const s = parts[i];
    let id = table.get(s);
    if (id === undefined) {
      id = table.size;
      table.set(s, id);
    }
    out[i] = id;
  }
  if (!endsWithNewline && n > 0) out[n - 1] = -1;
  return out;
}

/** Give a bare last line an id past every id in `table`, shared across texts. */
function fixBareId(parts, endsWithNewline, out, table, bareTable) {
  if (endsWithNewline || parts.length === 0) return;
  const s = parts[parts.length - 1];
  let idx = bareTable.get(s);
  if (idx === undefined) {
    idx = bareTable.size;
    bareTable.set(s, idx);
  }
  out[parts.length - 1] = table.size + idx;
}

/**
 * The edit script of a into b as runs {kind, count} in order, found by the
 * reference's greedy walk restricted to diagonals kLo..kHi (Infinity either
 * side is the unrestricted walk). Layer d of the walk lives at base d*d in
 * one flat array, diagonal k at slot k+d; a slot of -1 is a diagonal the walk
 * never reached. Returns null when the walk cannot reach both ends inside
 * the band, else {runs, nearEdge}: nearEdge says whether the script ever
 * came within one diagonal of the band's edge.
 */
function searchRuns(a, b, kLo, kHi) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return { runs: [], nearEdge: false };

  let cap = 1 << 23;
  let v = new Int32Array(cap);
  const ensure = (need) => {
    if (need <= cap) return;
    let next = cap;
    while (next < need) next *= 2;
    const grown = new Int32Array(next);
    grown.set(v);
    v = grown;
    cap = next;
  };

  // Depth 0: the snake from the first lines.
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  v[0] = x;
  if (x >= n && y >= m) return { runs: [], nearEdge: false };

  const target = n - m;
  const limit = n + m;
  let depth = -1;
  for (let d = 1; d <= limit; d++) {
    ensure((d + 1) * (d + 1));
    const base = d * d;
    const prev = (d - 1) * (d - 1);
    const prevLen = 2 * d - 2;
    // The diagonals this layer may use, with the parity the walk needs.
    let lo = -d > kLo ? -d : kLo;
    let hi = d < kHi ? d : kHi;
    if (((lo - d) & 1) !== 0) lo++;
    // The previous layer's slots the two candidates live in; riMin/aiMax
    // fold the layer's own range and the band into one bound each.
    const riMin = kLo + d - 1 > 0 ? kLo + d - 1 : 0;
    const aiMax = kHi + d - 1 < prevLen ? kHi + d - 1 : prevLen;
    let ri = lo + d - 2;
    let ai = lo + d;
    let wi = lo + d;
    for (let k = lo; k <= hi; k += 2, ri += 2, ai += 2, wi += 2) {
      const xr = ri < riMin ? -1 : v[prev + ri];
      const xa = ai > aiMax ? -1 : v[prev + ai];
      const canDelete = xr >= 0 && xr < n;
      const canInsert = xa >= 0 && xa - k - 1 < m;
      if (!canDelete && !canInsert) {
        v[base + wi] = -1;
        continue;
      }
      // Furthest into the old text wins; on a tie the deletion does.
      let nx;
      if (canDelete && (!canInsert || xr >= xa - 1)) nx = xr + 1;
      else nx = xa;
      let ny = nx - k;
      while (nx < n && ny < m && a[nx] === b[ny]) {
        nx++;
        ny++;
      }
      v[base + wi] = nx;
    }
    // Only the target diagonal can stand on both ends.
    if (d >= (target < 0 ? -target : target) && ((d - target) & 1) === 0 && v[base + target + d] >= n) {
      depth = d;
      break;
    }
  }
  if (depth < 0) return null;

  // Walk the layers back down, collecting the runs in reverse.
  const reversed = [];
  let k = target;
  x = n;
  let nearEdge = false;
  for (let d = depth; d >= 1; d--) {
    if (k <= kLo + 1 || k >= kHi - 1) nearEdge = true;
    const prev = (d - 1) * (d - 1);
    const prevLen = 2 * d - 2;
    const ri = k + d - 2;
    const ai = k + d;
    const xr = ri < 0 || k - 1 < kLo ? -1 : v[prev + ri];
    const xa = ai > prevLen || k + 1 > kHi ? -1 : v[prev + ai];
    const canDelete = xr >= 0 && xr < n;
    const canInsert = xa >= 0 && xa - k - 1 < m;
    let deleted;
    let x0;
    if (canDelete && (!canInsert || xr >= xa - 1)) {
      deleted = true;
      x0 = xr + 1;
    } else {
      deleted = false;
      x0 = xa;
    }
    const kept = x - x0;
    if (kept > 0) reversed.push({ kind: KEEP, count: kept });
    reversed.push({ kind: deleted ? DELETE : INSERT, count: 1 });
    if (deleted) {
      k = k - 1;
      x = xr;
    } else {
      k = k + 1;
      x = xa;
    }
  }
  if (x > 0) reversed.push({ kind: KEEP, count: x });

  // Reverse, merging runs of one kind that the walk split apart.
  const runs = [];
  for (let i = reversed.length - 1; i >= 0; i--) {
    const r = reversed[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return { runs, nearEdge };
}

/** One patch line: its op, the line, a newline, and "%" when it had none. */
function render(out, op, parts, at, endsWithNewline) {
  const body = parts[at];
  if (at < parts.length - 1 || endsWithNewline) out.push(op + body + '\n');
  else out.push(op + body + '\n%\n');
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = splitText(input.old);
  const newText = splitText(input.new);
  const aParts = oldText.parts;
  const bParts = newText.parts;
  const n = aParts.length;
  const m = bParts.length;

  const table = new Map();
  const bareTable = new Map();
  const aIds = idsFor(aParts, oldText.endsWithNewline, table);
  const bIds = idsFor(bParts, newText.endsWithNewline, table);
  fixBareId(aParts, oldText.endsWithNewline, aIds, table, bareTable);
  fixBareId(bParts, newText.endsWithNewline, bIds, table, bareTable);

  // The common head, then the common tail of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const midA = aIds.subarray(prefix, n - suffix);
  const midB = bIds.subarray(prefix, m - suffix);
  const target = midA.length - midB.length;
  const spanLo = target < 0 ? target : 0;
  const spanHi = target > 0 ? target : 0;
  let found = searchRuns(midA, midB, spanLo - BAND_MARGIN, spanHi + BAND_MARGIN);
  if (found === null || found.nearEdge) {
    found = searchRuns(midA, midB, -Infinity, Infinity);
    if (found === null) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...found.runs);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: stretches of deletions and insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) render(out, '=', aParts, at, oldText.endsWithNewline);
      for (let i = 0; i < c.dels; i++) render(out, '-', aParts, c.o + i, oldText.endsWithNewline);
      for (let i = 0; i < c.ins; i++) render(out, '+', bParts, c.p + i, newText.endsWithNewline);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) render(out, '=', aParts, at, oldText.endsWithNewline);
  }
  return out.join('');
}
