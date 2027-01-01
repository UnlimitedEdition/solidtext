// Builds the editor into web/dist. Run: npm install, then
//   node build.mjs                          one offline file, not indexed
//   node build.mjs https://your.address [out]   the same file with its address, open to search engines
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { build } from 'esbuild';
const here = name => new URL(name, import.meta.url), text = name => readFileSync(here(name), 'utf8').replace(/\r\n?/g, '\n');
const site = process.argv[2]?.replace(/\/+$/, '');
if (site && !/^https:\/\/[a-z0-9.-]+(\/[\w-]+)*$/.test(site)) throw Error('Expected an address such as https://example.org');
const EXAMPLES = [['Kitchen configurator', '../examples/kitchen-configurator'], ['Table', '../docs/examples/table'], ['Bookshelf', '../docs/examples/bookshelf'], ['Cabinet with a door', '../docs/examples/cabinet'],
  ['Fence', '../docs/examples/fence'], ['Stairs', '../docs/examples/stairs'], ['Flange', '../docs/examples/flange'], ['Electronics enclosure', '../docs/examples/enclosure'], ['Floor lamp', '../docs/examples/lamp'], ['Bracket in one piece', '../docs/examples/bracket'],
  ['Pipework', '../examples/pipework'], ['Steam locomotive', '../examples/locomotive-pro'], ['Arena with 5,000 seats', '../examples/arena-5000']].map(([name, file]) => { const source = text(file + '.solid'); return { name, source, scene: /^scene (\w+)/m.exec(source)[1] }; });
const GUIDE = text('../docs/language.md');
const CORE = deflateRawSync(readFileSync(here('../lib/solidtext.wasm')), { level: 9 }).toString('base64');
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(here('editor.mjs'))], bundle: true, minify: true, write: false, format: 'esm', target: 'es2023', charset: 'utf8', legalComments: 'none',
  plugins: [{ name: 'content', setup(b) {
    b.onResolve({ filter: /^solidtext:content$/ }, a => ({ path: a.path, namespace: 'content' }));
    b.onLoad({ filter: /.*/, namespace: 'content' }, () => ({ contents: 'export const EXAMPLES=' + JSON.stringify(EXAMPLES) + ';export const CORE=' + JSON.stringify(CORE) + ';export const GUIDE=' + JSON.stringify(GUIDE) }));
  } }]
});
const head = site ? `<link rel="canonical" href="${site}/">
<meta property="og:type" content="website"><meta property="og:url" content="${site}/"><meta property="og:title" content="Solidtext editor"><meta property="og:description" content="3D models from a few lines of code, in your browser.">` : '<meta name="robots" content="noindex">';
const html = text('index.src.html').replace('<!--HEAD-->', () => head).replace('/*CSS*/', () => text('editor.css')).replace('/*JS*/', () => outputFiles[0].text.replaceAll('</script', '<\\/script'));
const out = process.argv[3] ?? fileURLToPath(here('dist/index.html'));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(out, html.length);
