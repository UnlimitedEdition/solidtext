// Builds the editor into web/dist. Run: npm install, then
//   node build.mjs                          one offline file, not indexed
//   node build.mjs https://your.address     also robots.txt, sitemap.xml, llms.txt and the guide
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const here = name => new URL(name, import.meta.url), text = name => readFileSync(here(name), 'utf8').replace(/\r\n?/g, '\n');
const site = process.argv[2]?.replace(/\/+$/, '');
if (site && !/^https:\/\/[a-z0-9.-]+(\/[\w-]+)*$/.test(site)) throw Error('Expected an address such as https://example.org');
const EXAMPLES = [['Kitchen configurator', '../examples/kitchen-configurator'], ['Table', '../docs/examples/table'], ['Bookshelf', '../docs/examples/bookshelf'], ['Cabinet with a door', '../docs/examples/cabinet'],
  ['Fence', '../docs/examples/fence'], ['Stairs', '../docs/examples/stairs'], ['Flange', '../docs/examples/flange'], ['Electronics enclosure', '../docs/examples/enclosure'], ['Floor lamp', '../docs/examples/lamp'],
  ['Pipework', '../examples/pipework'], ['Steam locomotive', '../examples/locomotive-pro'], ['Arena with 5,000 seats', '../examples/arena-5000']].map(([name, file]) => { const source = text(file + '.solid'); return { name, source, scene: /^scene (\w+)/m.exec(source)[1] }; });
const GUIDE = text('../docs/language.md');
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(here('editor.mjs'))], bundle: true, minify: true, write: false, format: 'esm', target: 'es2023', charset: 'utf8', legalComments: 'none',
  plugins: [{ name: 'content', setup(b) {
    b.onResolve({ filter: /^solidtext:content$/ }, a => ({ path: a.path, namespace: 'content' }));
    b.onLoad({ filter: /.*/, namespace: 'content' }, () => ({ contents: 'export const EXAMPLES=' + JSON.stringify(EXAMPLES) + ';export const GUIDE=' + JSON.stringify(GUIDE) }));
  } }]
});
const head = site ? `<link rel="canonical" href="${site}/">
<meta property="og:type" content="website"><meta property="og:url" content="${site}/"><meta property="og:title" content="Solidtext editor"><meta property="og:description" content="3D models from a few lines of code, in your browser.">
<link rel="alternate" type="text/markdown" href="${site}/language.md"><link rel="describedby" href="${site}/llms.txt">` : '<meta name="robots" content="noindex">';
const html = text('index.src.html').replace('<!--HEAD-->', () => head).replace('/*CSS*/', () => text('editor.css')).replace('/*JS*/', () => outputFiles[0].text.replaceAll('</script', '<\\/script'));
mkdirSync(here('dist/'), { recursive: true });
const put = (name, data) => { writeFileSync(here('dist/' + name), data); console.log(name, data.length); };
put('index.html', html);
if (site) {
  put('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
  put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}/</loc><lastmod>${new Date().toISOString().slice(0, 10)}</lastmod></url></urlset>\n`);
  const pages = [['language', 'every shape, rule and limit, with ten common mistakes'], ['errors', 'error codes and the usual repair'], ['cli', 'check, build, render and parts from the command line'],
    ['api', 'the same from JavaScript'], ['guide', 'six steps from a board to a pipe run']];
  for (const [name] of pages) put(name + '.md', text(`../docs/${name}.md`));
  put('llms.txt', `# Solidtext\n\n> A small text language for parametric 3D models. Text in, closed solids out, as GLB or STL.\n\n## Docs\n\n` +
    pages.map(([name, about]) => `- [${name[0].toUpperCase() + name.slice(1)}](${site}/${name}.md): ${about}\n`).join('') + `\n## Tools\n\n- [Editor](${site}/): try code, change parameters and download the model\n- [Source](https://github.com/UnlimitedEdition/solidtext): MIT license\n`);
}
