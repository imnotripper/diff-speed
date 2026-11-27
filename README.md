[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/imnotripper/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/imnotripper/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed — a faster drop-in for makefun-diff 1.0.0

Entry for [make.fun's "Diff two texts faster, 27 November 2026" bounty](https://make.fun/bounty/diff-speed-01-run-20261126) ($100 in USDC).

`solve.js` (Node 22, zero dependencies) exports `run(input)`, which returns exactly the answer makefun-diff 1.0.0 returns for `{ old, new }` — the same patch, byte for byte — only faster. `main.ts` is the harness driver: it reads every case from `/input/cases.json`, answers each with `run`, and writes `/output/answers.json`.

## How it works

The reference builds one linked-list path object per (depth, diagonal) step and compares whole line strings in its snakes. This module instead:

1. **Tokenizes** exactly like the reference (split after every `\n`; a last line without `\n` is a line too), then trims the common prefix and the common suffix of what is left.
2. **Hashes each distinct line to an integer id** once per case (one shared map, so an id means the same line in both texts) and runs Myers's greedy search over integer arrays.
3. **Runs Myers over typed arrays**: one `Int32Array` per depth holding the furthest-x reached on each diagonal (`-1` where no path reaches), with the reference's exact rule — the step into a diagonal takes the deletion when it reaches further into the old text than the insertion, and the deletion on a tie; a step past either text's end is no candidate; from the step's point the path follows every line equal in both as far as it goes.
4. **Backtracks** through the trace to the edit script. The backtrack re-decides each step with the same rule and walks each snake back exactly to its step's point — never by equality alone, because the pair just before a step point can be equal by coincidence (repeated lines) and belongs to the previous depth's path, not to this snake. (That was a real bug in the first version, caught by differential testing against the reference.)
5. **Builds the patch** exactly like the reference: header line, hunks with 3 context lines, deletions before insertions inside a change run, `%` after a line with no trailing newline.

Deterministic: no clock, no randomness, no I/O, no environment reads.

## Verification

- **Correctness**: all 4 practice cases byte-identical to the kit's expected answers, and 1,514 differential-test cases (random small/medium texts with heavy line repetition, plus edge cases: empty texts, missing trailing newlines, identical texts, `\r` inside lines) byte-identical to the reference.
- **Speed** (practice set, 4 cases of ~21–31k lines each, this machine):

  | case | this `run()` | reference `run()` |
  |------|------------:|------------------:|
  | g-0001 | 484 ms | 939 ms |
  | g-0002 | 273 ms | 866 ms |
  | g-0003 | 277 ms | 864 ms |
  | g-0004 | 388 ms | 811 ms |
  | **total** | **1,422 ms** | **3,480 ms** |

  Whole process (including JSON I/O and Node startup): **2.16 s vs 5.02 s** — about **2.4× faster** than the house baseline.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=path/to/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Licence

MIT — see [LICENSE](LICENSE).
