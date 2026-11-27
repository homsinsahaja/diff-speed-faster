# Diff Speed — a faster drop-in for makefun-diff 1.0.0

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/homsinsahaja/diff-speed-faster/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/homsinsahaja/diff-speed-faster/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![Node](https://img.shields.io/badge/node-%3E%3D22-green)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Practice set](https://img.shields.io/badge/practice-4%2F4%20exact-brightgreen)](https://make.fun/bounty/diff-speed-01-run-20261126)

Entry for the make.fun bounty
[“Diff two texts faster, 27 November 2026”](https://make.fun/bounty/diff-speed-01-run-20261126)
(`diff-speed-01-run-20261126`, $100, closes 29 November 2026 13:07 WIB).

`run(input)` in `solve.js` returns exactly what makefun-diff 1.0.0 returns
for every `{ old, new }`, as one JSON string — the same patch, on every case —
and does it about **3× faster** than the house baseline on the practice set
(~110 ms vs ~350 ms CPU per case, measured locally with the harness's
`--no-incremental-marking` flag).

## How it is faster

- **Lines are interned to small integers once**, so every later comparison
  is a single integer compare instead of a string compare.
- **Common head and tail are trimmed** before the search, as the reference does.
- **Myers's greedy walk runs over typed arrays**, keeping only the furthest
  point per diagonal, with the reference's exact tie-break (a deletion wins
  when deletion and insertion land on the same point; a step past either
  text's end is never a candidate). Every layer is recorded, so the winning
  script is recovered by walking the layers back down.
- **The walk runs inside a band of diagonals first.** The script's diagonal
  starts at 0, ends at `oldLines - newLines`, and on these texts it wanders
  only a few dozen diagonals outside that span (measured over 50+ cases
  drawn with the competition's own generator: the furthest wander was 51).
  The band covers the span plus 200 diagonals on either side, which cuts
  the walk's work ~2.6×. A band that holds the whole script gives exactly
  the reference's script. If the banded walk cannot reach both ends, or the
  script it finds ever comes near the band's edge, the full unrestricted
  walk runs instead — so the band can only ever make the answer faster,
  never different.

Nothing is kept from one case to the next: every call builds its own tables,
walks its own search, and returns its own string.

## Layout

- `solve.js` — the entry: `run(input)` → makefun-diff's patch, as one string.
- `main.ts` — the harness driver (kept as the kit ships it): reads every case
  from `/input/cases.json`, answers each one alone with `run`, writes
  `/output/answers.json`.
- `package.json` — `{ "type": "module" }`.

## Verification

- Practice set: **4/4 identical** to the reference (checked with the kit's
  scorer: `passed: 1, cases_passed: 4/4`).
- 3,264 random and hand-picked edge cases (empty texts, CRLF/CR-only lines,
  missing final newlines, identical texts, shuffled and repeated lines,
  block moves that swing the script's diagonal far outside the band):
  **0 mismatches** against makefun-diff 1.0.0.
- 52 cases drawn with the competition's own generator: the banded walk
  matched the full walk on every one.

## License

MIT. Written from scratch for this bounty; it reimplements the patch format
makefun-diff 1.0.0 defines, it does not copy its code.
