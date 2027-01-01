Write a 3D model in Three.js for the task below.

## Task

{{TASK}}

## Rules for the model

- All dimensions are in millimetres. Y is up. Put the origin where the task says.
- The parameter named in the task must control the model, under exactly that name. The model will also be built with a different value of it.
- The grader checks the overall bounds and whether chosen points are inside material or empty. Colours and names are not checked.
- Every solid must be closed. Solids may overlap or touch, but then each must be a separate mesh.
- A through hole or hollow must really be empty.
- Give curved surfaces at least 32 segments per full circle, in a multiple of 4.

## What to submit

One Three.js ES module.

- Export `function build(THREE, params)` that returns an Object3D. Read the parameter from `params.<name>`, using the name from the task.
- Use only the `THREE` argument (three 0.188, core only, no addons). Do not import anything.
- Nothing is rendered: no scene, camera, lights or renderer are needed.

Reply with the complete contents of that one file and nothing else.
