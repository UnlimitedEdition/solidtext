# Solidtext vs Three.js model benchmark

Measures how often a language model produces a correct parametric 3D model in Solidtext and in Three.js from the same plain-English task.

## Files

| Path | Content |
|---|---|
| `tasks.json` | 20 tasks: text, parameter (default and changed value), checks. `tags` are for analysis only, do not show them to the model. |
| `lib/make-tasks.mjs` | Writes `tasks.json`. Edit tasks here, then run it. |
| `grade.mjs` | Grades one submission. |
| `verify.mjs` | Runs all references (must pass) and wrong variants (must fail). |
| `reference/`, `wrong/` | One correct and one deliberately wrong solution per task and tool. |
| `prompts/` | Prompt templates for the tested model. |

## Use

    npm install                                   # in bench/, Node 22
    node grade.mjs t10-bolt-flange answer.solid   # or answer.mjs
    node verify.mjs                               # add --verbose for every result
    SOLIDTEXT_ROOT=/path/to/solidtext node verify.mjs     # another Solidtext implementation
    node lib/make-tasks.mjs                       # after editing tasks

`grade.mjs` prints JSON and exits 0 on pass, 1 on fail.

## Checks

Applied to the default and to the changed parameter value, identically for both tools, on world-space triangles:

- `parameter`: the named parameter exists. Only detectable for Solidtext; in Three.js an ignored parameter shows up in the other checks of the changed value.
- `bounds`: overall bounding box within 1 mm.
- `material` / `empty`: probe points inside / outside, by ray parity per part or mesh (majority of three rays). A point is material if any part or mesh contains it.

`info.closedSurfaces` reports meshes with unpaired edges. It does not affect pass or fail. Part names, colours, triangle counts and manifoldness are not graded.

Solidtext values are set by rewriting the literal of the `param` declaration. The default is set explicitly too, as Three.js receives it in `params`; `info.declaredDefault` shows what the source declared.

The submission runs in a child process with a 20 s timeout and Node's permission model (no file writes, no child processes). Network access is not blocked, so run untrusted answers on a machine without network if that matters.

## Status

All references pass and all wrong variants fail for both tools. `hard/` holds ten harder tasks with the same structure; run them with `BENCH_TASKS=hard/tasks.json`. Results are in [RESULTS.md](RESULTS.md).

## Running a model

Fix the model, its settings and the prompt files before the first run, and change none of them between tools. For each task and tool, run several independent trials (at least 5), each in a fresh conversation.

1. Fill `{{TASK}}` with the task's `text`, and `{{GUIDE}}` with the whole of `docs/language.md`.
2. Save the reply as the submission. Treat code fences the same way for both tools (strip one enclosing fence).
3. Grade it.
4. If it failed and the report has a `toolError`, send back only `toolError` and `toolWarnings`, with "Fix the file and reply with the complete file only." Do this at most twice.

Never send the check reasons to the model: they contain the expected answer. Errors that occur only at the changed value are not in `toolError`.

Report per tool, with the number of trials:

- **First-try pass**: passed without repair.
- **Pass after at most 2 repairs**.
- **Output characters**: `info.outputCharacters`, for the first answer and summed over all attempts. Report it for passing answers separately.

Also report how many failures had no tool error, since those get no repair.

## Limits of the conclusions

- **Familiarity differs.** Models have seen much Three.js code and little or no Solidtext. Solidtext gets a guide in the prompt, Three.js does not. The result describes "this model with this guide", and changes with the guide. Count the guide's input size as a cost of Solidtext.
- **Repairs favour the stricter tool.** Solidtext rejects bad units, crossing holes and invalid geometry with a line number. Three.js often returns wrong geometry silently, which gets no repair. That is a real difference between the tools, but it is not model skill.
- **The domain favours Solidtext.** Configurator and technical parts built from plates, round stock, holes, counts and conditions are what Solidtext was designed for. Free-form shapes, textures, animation, booleans beyond through holes and large scenes are not tested, and Three.js covers far more of them.
- **Task selection.** Tasks and references have one author, who worked inside the Solidtext code and knew what it can express. Nothing that Solidtext cannot express is included. Have someone independent add tasks before publishing numbers.
- **Neutral but not perfect rules.** The closed-solid rule matters more for Three.js, where overlapping solids merged into one geometry, or open shapes, are easy to write and fail the probes.
- **Probes are samples.** A small deviation between probe points, away from the bounds, can pass. Features thinner than about 5 mm are not tested.
- **References show the grader is satisfiable**, not that tasks are equally hard in both tools or that the text is unambiguous. Review failures by hand for ambiguity and fix the task for both tools.
- **Small sample.** 20 tasks support only large differences, and only for the models actually run.
