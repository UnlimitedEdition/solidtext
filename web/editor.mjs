import { compile } from '../compiler/compiler.mjs';
import { build } from '../runtime/scene.mjs';
import { View } from '../renderer/view.mjs';
import { patchParameters } from '../interchange/parameter-editor.mjs';
import { exportGLB } from '../interchange/glb.mjs';
import { encodeSTL } from '../lib/stl.mjs';
import { partsCSV, partsList } from '../lib/bom.mjs';
import { EXAMPLES, GUIDE } from 'solidtext:content';

const $ = id => document.getElementById(id), code = $('code');
const LIMIT = 32768, WORK = 'solidtext-work', MINE = 'solidtext-mine';
const node = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
const number = (v, digits = 0) => v.toLocaleString('en-US', { maximumFractionDigits: digits });
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode or full */ } },
  clear() { try { localStorage.removeItem(WORK); localStorage.removeItem(MINE); } catch { /* private mode */ } }
};
// The last state is kept, and the visitor's own model separately, so that
// opening an example never destroys it.
function keep() {
  if (!keepDraft) return;
  const example = EXAMPLES[$('example').value];
  if (example && plan && plan.scene !== example.scene) $('example').value = '';
  store.set(WORK, JSON.stringify({ example: $('example').value, text: code.value }));
  if ($('example').value === '') store.set(MINE, code.value);
}

let view = null, model = null, plan = null, selected = null, ranges = new Map(), timer = 0, keepDraft = true;
try { view = new View($('view')); } catch { view = null; }
if (!view?.ready) { view = null; $('view').hidden = true; $('nogl').hidden = false; document.querySelector('.views').hidden = true; }
const HOME = { yaw: 0.6, elevation: 0.5, zoom: 1.05, perspective: true };
if (view) view.camera = { ...HOME };
function draw() { if (view && model) try { view.draw(model, 0, selected); } catch { /* context lost; restored below */ } }

let toastTimer = 0;
function toast(text) { $('toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 4000); }

// Build: a failed edit keeps the last valid model on screen.
function update(fromControls = false) {
  clearTimeout(timer);
  let error = null;
  try {
    const nextPlan = compile(code.value), next = build(nextPlan, null, null, null, model);
    if (view) view.adopt(view.stage(next, true));
    plan = nextPlan; model = next;
    if (!model.parts.some(p => p.id === selected)) select(null);
  } catch (e) { error = e; }
  draw(); report(error); gutter(error?.line);
  if (!error && !fromControls) controls();
  if (!error) { facts(); inventory(); }
  keep();
}
function report(error) {
  const box = $('message');
  $('state').textContent = error ? 'Needs a fix' : 'Valid'; $('state').className = 'tag ' + (error ? 'bad' : 'ok');
  for (const id of ['glb', 'stl']) $(id).disabled = Boolean(error) || !model;
  if (!error) { box.replaceChildren(node('p', 'Change the code or move a slider. The model follows.')); return; }
  const line = error.line ?? 1, column = error.column ?? 1, go = node('button', 'Go to line ' + line);
  go.type = 'button'; go.onclick = () => focusAt(line, column);
  box.replaceChildren(node('p', 'Line ' + line + ': ' + error.message, 'bad'), ...(error.hint ? [node('p', error.hint)] : []), ...(model ? [node('p', 'The last valid model stays on screen.')] : []), go);
}
function facts() {
  const [lo, hi] = model.bounds, size = hi.map((v, i) => number(v - lo[i], 1)).join(' × ');
  $('facts').replaceChildren(...[['Size', size + ' mm'], ['Parts', number(model.parts.length)], ['Triangles', number(model.triangles)]]
    .map(([name, value]) => { const row = node('div'); row.append(node('dt', name), node('dd', value)); return row; }));
}

// Parts list. Rows are written only while the list is open.
let parts = null;
function inventory() {
  parts = partsList(model);
  $('total').textContent = [parts.rows.length + ' different', parts.pipe ? number(parts.pipe / 1000, 2) + ' m of pipe' : '', parts.mass ? number(parts.mass, 1) + ' kg' : ''].filter(Boolean).join(' · ');
  $('unweighed').textContent = parts.unweighed ? 'Parts without density(): ' + number(parts.unweighed) + '. Their mass is not included.' : '';
  if (!$('list').open) return;
  $('rows').replaceChildren(...parts.rows.slice(0, 500).map(r => {
    const row = node('tr'), name = node('th', r.name); name.scope = 'row';
    row.append(name, ...[number(r.quantity), r.description, r.length === null ? '–' : number(r.length, 1), r.mass === null ? '–' : number(r.mass * r.quantity, 2)].map(v => node('td', v))); return row;
  }));
}
$('list').ontoggle = () => { if (model) inventory(); };
$('csv').onclick = () => download(partsCSV(parts, { decimalComma: (1.5).toLocaleString().includes(',') }), '-parts.csv', 'text/csv');

// Line numbers follow the text area.
let shownLines = 0, shownBad = 0;
function gutter(bad = 0) {
  const count = code.value.split('\n').length;
  if (count !== shownLines || bad !== shownBad) {
    const rows = Array.from({ length: count }, (_, i) => String(i + 1));
    if (bad) $('lines').replaceChildren(rows.slice(0, bad - 1).map(r => r + '\n').join(''), node('span', rows[bad - 1] ?? '', 'bad'), '\n' + rows.slice(bad).join('\n'), '\n\n');
    else $('lines').textContent = rows.join('\n') + '\n\n';
    shownLines = count; shownBad = bad;
  }
  $('lines').scrollTop = code.scrollTop;
}
function focusAt(line, column = 1) {
  const before = code.value.split('\n').slice(0, line - 1).reduce((n, row) => n + row.length + 1, 0);
  code.focus(); code.setSelectionRange(before + column - 1, before + column - 1);
  code.scrollTop = Math.max(0, (line - 5) * 24); $('lines').scrollTop = code.scrollTop;
}
code.addEventListener('scroll', () => { $('lines').scrollTop = code.scrollTop; });
code.addEventListener('input', () => { keepDraft = true; gutter(shownBad); clearTimeout(timer); timer = setTimeout(update, 250); });

// Controls come from the parameters declared in the source.
const UNIT = { length: 'mm', angle: 'deg', scalar: '' };
function rangeFor({ name, kind, value }) {
  const known = ranges.get(name);
  if (known && known.kind === kind && value >= known.min && value <= known.max) return known;
  const size = Math.abs(value) || (kind === 'angle' ? 90 : 10);
  let range;
  if (kind === 'scalar' && Number.isInteger(value)) range = { min: Math.min(value, 1), max: Math.max(10, value * 3), step: 1 };
  else if (kind === 'angle') range = { min: value < 0 ? -360 : 0, max: 360, step: 1 };
  else { const step = 10 ** Math.floor(Math.log10(size) - 1.3); range = { min: value < 0 ? -3 * size : Math.max(step, Math.floor(size * 0.2 / step) * step), max: Math.ceil(size * 3 / step) * step, step }; }
  range.kind = kind; ranges.set(name, range); return range;
}
const tidy = v => String(Number(v.toFixed(6)));
function change(name, text) {
  try {
    const next = patchParameters(code.value, { [name]: text }).source, top = code.scrollTop;
    code.value = next; code.scrollTop = top; keepDraft = true; update(true); return true;
  } catch (e) {
    if (e.line) report(e); else toast('Edit ' + name + ' directly in the code.');
    return false;
  }
}
function controls() {
  const list = plan.params.map(p => {
    const id = 'p-' + p.name, label = node('label', p.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase())); label.htmlFor = id;
    if (p.kind === 'bool') {
      const row = node('div', '', 'check'), box = document.createElement('input'); Object.assign(box, { type: 'checkbox', id, checked: p.value });
      box.onchange = () => { if (!change(p.name, String(box.checked))) box.checked = !box.checked; }; row.append(box, label); return row;
    }
    const row = node('div', '', 'field'), top = node('div', '', 'top'), value = node('span', '', 'value'), slide = document.createElement('input'), exact = document.createElement('input');
    const { min, max, step } = rangeFor(p), unit = UNIT[p.kind];
    Object.assign(exact, { type: 'number', id, step: 'any', value: tidy(p.value) });
    Object.assign(slide, { type: 'range', min, max, step }); slide.value = p.value; slide.setAttribute('aria-label', label.textContent + ' slider');
    slide.oninput = () => { exact.value = tidy(Number(slide.value)); change(p.name, exact.value + unit); };
    exact.onchange = () => { if (!Number.isFinite(exact.valueAsNumber)) return; const text = tidy(exact.valueAsNumber); if (/^-?\d+(\.\d+)?$/.test(text) && change(p.name, text + unit)) slide.value = text; };
    value.append(exact, node('span', unit, 'unit')); top.append(label, value); row.append(top, slide); return row;
  });
  $('params').replaceChildren(...(list.length ? list : [node('p', 'Add a line such as "param width = 100mm;" inside the scene to get a slider here.')]));
}

// Camera: drag to turn, wheel or pinch to zoom, tap to identify a part.
function select(id) {
  selected = id; const part = model?.parts.find(p => p.id === id);
  $('picked').textContent = part ? part.id + ' · line ' + part.line : 'Tap a part to see its name and line.';
}
if (view) {
  const canvas = $('view'), fingers = new Map(); let moved = 0, spread = 0;
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const zoom = k => { view.camera.zoom = Math.max(0.3, Math.min(20, view.camera.zoom * k)); draw(); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; if (fingers.size === 2) { spread = gap(); moved = 99; } });
  canvas.addEventListener('pointermove', e => {
    const last = fingers.get(e.pointerId); if (!last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) { const now = gap(); if (spread > 0 && now > 0) zoom(now / spread); spread = now; return; }
    moved += Math.hypot(dx, dy); if (moved < 5 || fingers.size > 2) return;
    view.camera.yaw -= dx * 0.008; view.camera.elevation = Math.max(-1.5, Math.min(1.5, view.camera.elevation + dy * 0.008)); draw();
  });
  const end = e => { if (!fingers.delete(e.pointerId)) return; if (e.type === 'pointerup' && moved < 5) { const r = canvas.getBoundingClientRect(); select(view.hit((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2)); draw(); } };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.001)); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const turn = { ArrowLeft: [0.1, 0], ArrowRight: [-0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
    if (turn) { view.camera.yaw += turn[0]; view.camera.elevation = Math.max(-1.5, Math.min(1.5, view.camera.elevation + turn[1])); draw(); }
    else if (e.key === '+' || e.key === '=') zoom(1.2); else if (e.key === '-') zoom(1 / 1.2); else return;
    e.preventDefault();
  });
  const VIEWS = { fit: HOME, front: { yaw: 0, elevation: 0, zoom: 1.05 }, side: { yaw: Math.PI / 2, elevation: 0, zoom: 1.05 }, top: { yaw: 0, elevation: Math.PI / 2, zoom: 1.05 } };
  for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => { view.camera = { ...VIEWS[b.dataset.view] }; draw(); };
  $('closer').onclick = () => zoom(1.25); $('farther').onclick = () => zoom(0.8);
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { view.init(); if (model) view.adopt(view.stage(model)); draw(); });
  new ResizeObserver(draw).observe(canvas);
}

// Files and links. Nothing leaves the browser.
function download(data, extension, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = (plan?.scene ?? 'model') + extension;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('glb').onclick = () => { try { download(exportGLB(model, 0, null, { normals: true }), '.glb', 'model/gltf-binary'); } catch (e) { toast(e.message); } };
$('stl').onclick = () => download(encodeSTL(model), '.stl', 'model/stl');
$('save').onclick = () => download(code.value, '.solid', 'text/plain');
$('open').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0]; $('file').value = ''; if (!file) return;
  if (file.size > LIMIT) { toast('The file is larger than 32 KB.'); return; }
  $('example').value = ''; keepDraft = true; load(await file.text());
};
async function squeeze(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), chunks = []; let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel(); throw Error('too large'); } chunks.push(value); }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { window.prompt('Copy this text:', text); } }
$('share').onclick = async () => {
  const packed = await squeeze(new TextEncoder().encode(code.value), new CompressionStream('deflate-raw'), LIMIT * 2);
  const hash = '#g=' + btoa(Array.from(packed, b => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  await copy(location.href.split('#')[0] + hash, 'Link copied. It contains the whole model.');
};
async function shared() {
  const match = /^#g=([\w-]+)$/.exec(location.hash); if (!match || match[1].length > LIMIT * 2) return null;
  try {
    const packed = Uint8Array.from(atob(match[1].replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(await squeeze(packed, new DecompressionStream('deflate-raw'), LIMIT));
  } catch { toast('This link is damaged, so the model could not be opened.'); return null; }
}
$('guide').onclick = () => copy(GUIDE + '\n\n## Your task\nWrite one complete Solidtext program for the request below. Reply with the code only.\n\nRequest: ', 'Guide copied. Paste it into your assistant and add your request.');
$('forget').onclick = () => { keepDraft = false; store.clear(); toast('Draft deleted from this browser.'); };

function load(text) { ranges = new Map(); select(null); if (view) view.camera = { ...HOME }; code.value = text.replace(/\r\n?/g, '\n'); code.scrollTop = 0; update(); }
$('example').append(new Option('Your model', ''), ...EXAMPLES.map(({ name }, i) => new Option(name, String(i))));
$('example').onchange = () => {
  const e = EXAMPLES[$('example').value]; keepDraft = true;
  if (e) load(e.source); else { const mine = store.get(MINE); if (mine?.trim()) load(mine); else toast('You have no saved model yet. Change the code to start one.'); }
};
addEventListener('hashchange', async () => { const text = await shared(); if (text !== null) { $('example').value = ''; load(text); } });

const start = await shared();
let last = null;
try { last = JSON.parse(store.get(WORK)); } catch { /* unreadable draft */ }
if (start !== null) { keepDraft = false; $('example').value = ''; load(start); }
else if (typeof last?.text === 'string' && last.text.trim()) { $('example').value = EXAMPLES[last.example] ? last.example : ''; load(last.text); }
else { keepDraft = false; $('example').value = '0'; load(EXAMPLES[0].source); }
