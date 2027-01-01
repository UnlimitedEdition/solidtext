// Public API in Node. The work is done by the Rust core in solidtext.wasm.
import { readFileSync } from 'node:fs';
import { load, toCSV, toPNG } from './core.mjs';

load(readFileSync(new URL('./solidtext.wasm', import.meta.url)));
export { build, check, compile, patch, toCSV, toGLB, toParts, toSTL } from './core.mjs';
// options: params, time, width, height, view ("iso", "front", "side" or "top").
export const renderPNG = (source, options) => Buffer.from(toPNG(source, options));
