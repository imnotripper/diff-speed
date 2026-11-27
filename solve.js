// diff-speed-01-run-20261126 — a faster drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff 1.0.0 for every input, faster: the reference
// builds one linked-list path object per (depth, diagonal) step and
// compares whole line strings in its snakes; this module hashes each
// distinct line to an integer id once per case and runs Myers's greedy
// search over integer arrays, keeping the full trace of furthest-x
// values (one Int32Array per depth) and backtracking to the edit script.
//
// The search rule is the reference's, exactly: common prefix, then common
// suffix of what is left; between them Myers's greedy search where the
// step into a diagonal takes the deletion when it reaches further into
// the old text than the insertion, and the deletion on a tie; a step past
// either text's end is no candidate; from the step's point the path
// follows every line equal in both as far as it goes; the first path to
// reach both ends is the script. The patch format (header, hunks with 3
// context lines, deletions before insertions, "%" after a line with no
// trailing newline) is the reference's too.
//
// Deterministic: no clock, no randomness, no I/O, no environment reads.
// Node 22, no dependencies.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * Myers's greedy search over the middle slices (line-id arrays `a` and
 * `b`, lengths n and m), returning the edit runs [{ kind, count }] in
 * order. Trace: vs[d] is an Int32Array holding, for each diagonal
 * k = -d..d step 2, the x (old lines consumed) reached at depth d after
 * the snake; -1 where no path reaches that diagonal at that depth.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  // Depth 0: the snake from (0, 0).
  let x0 = 0;
  let y0 = 0;
  while (x0 < n && y0 < m && a[x0] === b[y0]) { x0++; y0++; }
  const vs = [new Int32Array([x0])];
  if (x0 >= n && y0 >= m) return [];
  const maxEdit = n + m;
  let foundD = -1;
  let foundK = 0;
  for (let d = 1; d <= maxEdit; d++) {
    const prev = vs[d - 1];
    const cur = new Int32Array(2 * d + 1).fill(-1);
    for (let k = -d, idx = 0; k <= d; k += 2, idx++) {
      // Previous depth's diagonals k-1 (deletion source) and k+1
      // (insertion source) live at prev[idx - 1] and prev[idx].
      const prevDel = idx - 1 >= 0 ? prev[idx - 1] : -1;
      const prevIns = idx < prev.length ? prev[idx] : -1;
      // A deletion consumes old line prevDel (0-based); an insertion
      // consumes new line prevIns - k - 1. Past either end: no candidate.
      const canRemove = prevDel >= 0 && prevDel < n;
      const canAdd = prevIns >= 0 && prevIns - k - 1 < m;
      if (!canRemove && !canAdd) continue;
      // Further into the old text wins; the deletion wins a tie.
      const byDeletion = canRemove && (!canAdd || prevDel + 1 >= prevIns);
      let x;
      if (byDeletion) {
        x = prevDel + 1;
      } else {
        x = prevIns;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      cur[idx] = x;
      if (x >= n && y >= m) {
        foundD = d;
        foundK = k;
        break;
      }
    }
    vs.push(cur);
    if (foundD >= 0) break;
  }
  if (foundD < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (n, m) at depth foundD. At each depth the step into
  // (d, k) is re-decided with the same rule as the forward pass, which
  // also gives the step's point; the snake is walked back exactly to
  // that point — never by equality alone, because the pair just before
  // the step point can be equal by coincidence (repeated lines) and
  // belongs to the previous depth's path, not to this snake.
  const rev = [];
  let d = foundD;
  let k = foundK;
  let x = n;
  let y = m;
  while (d > 0) {
    const prev = vs[d - 1];
    const idx = (k + d) / 2;
    const prevDel = idx - 1 >= 0 ? prev[idx - 1] : -1;
    const prevIns = idx < prev.length ? prev[idx] : -1;
    const canRemove = prevDel >= 0 && prevDel < n;
    const canAdd = prevIns >= 0 && prevIns - k - 1 < m;
    const byDeletion = canRemove && (!canAdd || prevDel + 1 >= prevIns);
    // The step's point: the snake runs from here to (x, y).
    const xs = byDeletion ? prevDel + 1 : prevIns;
    const keep = x - xs;
    if (keep > 0) rev.push({ kind: KEEP, count: keep });
    x = xs;
    y = xs - k;
    if (byDeletion) {
      rev.push({ kind: DELETE, count: 1 });
      x--;
      k--;
    } else {
      rev.push({ kind: INSERT, count: 1 });
      y--;
      k++;
    }
    d--;
  }
  // Depth 0's snake, from the origin.
  if (x > 0) rev.push({ kind: KEEP, count: x });
  rev.reverse();
  // Merge adjacent runs of one kind (the backtrack emits one step at a
  // time; the snakes are already maximal).
  const runs = [];
  for (const r of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input: its patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  // Hash the middle slices' lines to integer ids (one shared map, so an
  // id means the same line in both texts) and run Myers over ids.
  const ids = new Map();
  const hashLines = (lines, from, to) => {
    const out = new Int32Array(to - from);
    for (let i = from; i < to; i++) {
      const line = lines[i];
      let id = ids.get(line);
      if (id === undefined) {
        id = ids.size;
        ids.set(line, id);
      }
      out[i - from] = id;
    }
    return out;
  };
  const midRuns = editRuns(
    hashLines(a, prefix, n - suffix),
    hashLines(b, prefix, m - suffix),
  );
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...midRuns);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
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
    let c = changes[changes.length - 1];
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
    const h = hunks[hunks.length - 1];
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
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
