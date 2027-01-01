# Results

One small language model, one run per task set and tool, no code execution and no repairs. Graded by `grade.mjs`. Date: 2027-01-01.

## Ten harder tasks

Tasks and guide were fixed before the run, and each task was first solved in both tools.

| Tool | Correct at first try | Code, total bytes |
|---|---|---|
| Three.js | 10/10 | 14,854 |
| Solidtext 0.6 with `docs/language.md` | 10/10 | 5,624 |

- Solidtext code is 62% shorter. Largest difference: a pipe with two bends, 178 against 3,157 characters. Smallest: arched openings, 983 against 1,247.
- The whole run used about the same number of tokens for both tools, because instructions and reading outweigh the code.
- Answers are in `hard/answers`. Repeat one with `BENCH_TASKS=hard/tasks.json node grade.mjs h01-pipe-run hard/answers/h01-pipe-run.solid`.

## Twenty basic tasks

| Round | Tool | Correct at first try | Code, total bytes |
|---|---|---|---|
| 1 | Three.js | 20/20 | 17,342 |
| 1 | Solidtext, first guide | 0/20 | 10,569 |
| 2 | Solidtext, corrected guide, new run | 19/20 | 11,157 |

- Round 1 failed on one repeated mistake: `param` before `scene`. The guide did not say where it belongs.
- Round 2 failed on `t12-perforated-panel`, where a placeholder was left instead of the holes.

## What this shows and what it does not

- A model that has never seen the language can write correct programs from one page, with clearly less code than in Three.js.
- It does not show that Solidtext is more accurate than Three.js: both are at the ceiling of these tasks.
- The guide was improved using the basic tasks, so round 2 is not independent evidence. One run per set is a small sample, and one author wrote the tasks, the references and the language.
- The runs used the language under its earlier name, Geo64. Only the header word and the file extension have changed since.
