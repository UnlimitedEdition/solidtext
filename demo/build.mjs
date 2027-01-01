// Bundles the demo into one offline HTML file. Run: npm install, then npm run build.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
const here = name => new URL(name, import.meta.url);
const { outputFiles } = await build({
  entryPoints: [here('demo.mjs').pathname.replace(/^\/([A-Za-z]:)/, '$1')], bundle: true, minify: true, write: false, format: 'esm',
  target: 'es2023', loader: { '.solid': 'text' }, legalComments: 'inline', charset: 'utf8'
});
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(here('index.src.html'), 'utf8')
  .replace('/*CSS*/', () => readFileSync(here('demo.css'), 'utf8')).replace('/*JS*/', () => js);
mkdirSync(here('dist/'), { recursive: true });
writeFileSync(here('dist/index.html'), html);
console.log('dist/index.html', html.length, 'characters');
