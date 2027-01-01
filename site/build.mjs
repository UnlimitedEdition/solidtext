// Builds the public site into site/dist. Run: npm install here and in web/, then npm run build.
// Every program in the documentation is compiled and its picture is made here, so neither can go stale.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { check, renderPNG } from '../lib/index.mjs';

const SITE = (process.argv[2] ?? 'https://unlimitededition.github.io/solidtext').replace(/\/+$/, '');
const REPO = 'https://github.com/UnlimitedEdition/solidtext';
const BASE = new URL(SITE).pathname.replace(/\/$/, '');
const root = new URL('../', import.meta.url), out = new URL('dist/', import.meta.url);
const text = name => readFileSync(new URL(name, root), 'utf8').replace(/\r\n?/g, '\n');
const put = (name, data) => { mkdirSync(new URL('./', new URL(name, out)), { recursive: true }); writeFileSync(new URL(name, out), data); };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const lessons = readdirSync(new URL('docs/learn/', root)).sort().map(file => {
  const source = text('docs/learn/' + file), slug = file.slice(3, -3);
  return { file: 'docs/learn/' + file, path: 'learn/' + slug + '/', title: /^# (.+)/.exec(source)[1], source };
});
const LESSON_ABOUT = ['One board: scene, part, shape, color and units.', 'Place parts and name the sizes people can change.', 'Box, cylinder, tube, sphere, cone, extrude, lathe, loft.', 'Lay parts down and move several at once.',
  'Rows, circles and grids from one line.', 'Bolt circles, perforated sheets, chamfers and fillets.', 'Define a thing once, use it many times.', 'Optional parts, choices, comparisons and math.', 'Pipe runs, handles and bends.', 'Glass, steel, light, weight, and files for print and web.'];
lessons.forEach((l, i) => { l.about = LESSON_ABOUT[i]; l.description = `Lesson ${i + 1} of ${lessons.length} in Solidtext, the text language for 3D models. ${l.about}`; });

const REFERENCE = [
  { file: 'docs/language.md', path: 'language/', title: 'Language reference', about: 'Every shape, clause, rule and limit on one page.', description: 'The complete Solidtext language on one page: shapes, clause order, units, math, conditions, limits and ten common mistakes with their fixes.' },
  { file: 'docs/errors.md', path: 'errors/', title: 'Errors', about: 'What each message means and how to repair it.', description: 'Solidtext error codes, what each one means and the usual repair, with an example of a hole that does not fit and the hint that fixes it.' },
  { file: 'docs/cli.md', path: 'cli/', title: 'Command line', about: 'Check, build, render and parts list.', description: 'Solidtext command line: check a program, build GLB or STL, render a PNG and write a parts list. Options, exit codes and JSON output for tools.' },
  { file: 'docs/api.md', path: 'api/', title: 'JavaScript API', about: 'The same from your own code.', description: 'Use Solidtext from JavaScript: check, toGLB, toSTL, renderPNG and toParts, with parameters, return values and a complete working example.' },
  { file: 'docs/guide.md', path: 'guide/', title: 'Quick guide', about: 'The language in six steps.', description: 'A quick guide to Solidtext in six steps, from one board to a pipe run with bends. Each step has a program, a picture and a link to the editor.' },
  { file: 'docs/uputstvo.md', path: 'sr/', title: 'Uputstvo na srpskom', about: 'Šest koraka na srpskom jeziku.', lang: 'sr-Latn', description: 'Uputstvo za Solidtext, jezik za 3D modele, u šest kratkih koraka: od jedne daske do cevovoda. Svaki korak ima program, sliku i vezu ka editoru.' }
];
const PATHS = new Map([...lessons, ...REFERENCE, { file: 'docs/examples.md', path: 'examples/' }].map(p => [p.file, p.path]));

const WORDS = /(\/\/[^\n]*)|(#[0-9a-fA-F]{6}\b)|\b(solidtext|scene|param|let|fn|part|group|repeat|component|instance|if|else|at|rotate|spin|color|material|glow|density|hole|holes|chamfer|fillet|box|cylinder|tube|sphere|cone|extrude|lathe|loft|pipe|and|or|not|true|false)\b|\b(\d+(?:\.\d+)?(?:mm|cm|m|deg|rad)?)\b/g;
const paint = source => { let html = '', at = 0; for (const m of source.matchAll(WORDS)) { html += esc(source.slice(at, m.index)) + `<span class="${m[1] ? 'c' : m[2] ? 'h' : m[3] ? 'k' : 'n'}">${esc(m[0])}</span>`; at = m.index + m[0].length; } return html + esc(source.slice(at)); };
const openLink = source => `${BASE}/editor/#g=${deflateRawSync(source, { level: 9 }).toString('base64url')}`;
const pictures = new Map();
function picture(source, width = 960, height = 640) {
  const result = check(source); if (!result.ok) throw Error(JSON.stringify(result.errors[0]) + '\n' + source);
  const { scene, parts } = result.stats, key = createHash('sha256').update(source + width + height).digest('hex').slice(0, 8);
  const name = `img/${scene.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}-${key}.png`;
  if (!pictures.has(name)) { pictures.set(name, true); put(name, renderPNG(source, { width, height })); }
  return { src: `${BASE}/${name}`, alt: `3D model ${scene.replace(/([a-z])([A-Z])/g, '$1 $2')}, ${parts} ${parts === 1 ? 'part' : 'parts'}`, width, height };
}
const img = (p, first) => `<img src="${p.src}" alt="${esc(p.alt)}" width="${p.width}" height="${p.height}"${first ? '' : ' loading="lazy"'} decoding="async">`;

function page(source, { file, lang = 'en' }) {
  let count = 0, tables = 0; const sr = lang !== 'en', used = new Set();
  const md = new Marked({ renderer: {
    heading({ tokens, depth }) { const html = this.parser.parseInline(tokens); let id = html.replace(/<[^>]+>|&\w+;/g, '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); while (used.has(id)) id += '-2'; used.add(id); return `<h${depth} id="${id}">${html}</h${depth}>\n`; },
    table(token) { const cell = (c, tag) => `<${tag}${tag === 'th' ? ' scope="col"' : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`; return `<div class="scroll" tabindex="0" role="region" aria-label="${sr ? 'Tabela' : 'Table'} ${++tables}: ${esc(token.header[0].text)}"><table><thead><tr>${token.header.map(c => cell(c, 'th')).join('')}</tr></thead><tbody>${token.rows.map(r => `<tr>${r.map(c => cell(c, 'td')).join('')}</tr>`).join('')}</tbody></table></div>\n`; },
    code({ text: code, lang: kind }) {
      if (kind !== 'solidtext') return `<pre class="text" tabindex="0"><code>${esc(code)}</code></pre>\n`;
      return `<div class="program"><pre tabindex="0"><code>${paint(code)}</code></pre>${img(picture(code + '\n'), count++ === 0)}<div class="acts"><a class="btn main" href="${openLink(code + '\n')}">${sr ? 'Otvori u editoru' : 'Open in the editor'}</a><button class="btn" type="button" data-copy>${sr ? 'Kopiraj kod' : 'Copy code'}</button></div></div>\n`;
    },
    link({ href, tokens }) {
      if (!/^(https?:|mailto:|#)/.test(href)) {
        const [target, hash = ''] = href.split('#'), full = new URL(target, 'file:///' + file).pathname.slice(1);
        href = PATHS.has(full) ? `${BASE}/${PATHS.get(full)}${hash && '#' + hash}` : `${REPO}/${/\.\w+$/.test(full) ? 'blob' : 'tree'}/main/${full}`;
      }
      return `<a href="${esc(href)}">${this.parser.parseInline(tokens)}</a>`;
    }
  } });
  return md.parse(source);
}

const SCRIPT = `for(const b of document.querySelectorAll('[data-copy]'))b.onclick=async()=>{const t=b.textContent;try{await navigator.clipboard.writeText(b.closest('.program,article').querySelector('pre').textContent);b.textContent=document.documentElement.lang==='en'?'Copied':'Kopirano'}catch{b.textContent='Ctrl+C'}setTimeout(()=>b.textContent=t,1600)};const s=document.querySelector('.side details');if(s&&matchMedia('(min-width:1000px)').matches)s.open=true;`;
const CSS = text('site/site.css').trim(), hash = s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'";
const ICON = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath fill='%230b6652' d='M16 2l12 7v14l-12 7-12-7V9z'/%3E%3Cpath fill='%23bfe3d8' d='M16 2l12 7-12 7L4 9z'/%3E%3C/svg%3E`;
const NAV = [['learn/', 'Learn'], ['language/', 'Reference'], ['examples/', 'Examples'], ['editor/', 'Editor']];
const map = [];
function write(path, { title, description, body, lang = 'en', markdown, data, index = true, alternates = '' }) {
  const url = `${SITE}/${path}`, full = title.includes('Solidtext') ? title : title + ' | Solidtext';
  const ld = data ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n` : '';
  const scripts = [SCRIPT, ...(data ? [JSON.stringify(data).replace(/</g, '\\u003c')] : [])].map(hash).join(' ');
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src ${hash(CSS)}; script-src ${scripts}; base-uri 'none'; form-action 'none'">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<meta name="author" content="Milan Tošić">
<meta name="referrer" content="strict-origin-when-cross-origin">
${index ? `<link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Solidtext"><meta property="og:url" content="${url}"><meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${SITE}/img/share.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="describedby" type="text/plain" href="${SITE}/llms.txt">` : '<meta name="robots" content="noindex">'}
${markdown ? `<link rel="alternate" type="text/markdown" href="${SITE}/${markdown}">\n` : ''}${alternates}<meta name="theme-color" content="#e6ecee">
<link rel="icon" href="${ICON}">
<style>${CSS}</style>
${ld}</head>
<body>
<a class="skip" href="#main">${lang === 'en' ? 'Skip to the content' : 'Preskoči na sadržaj'}</a>
<header class="top"><a class="mark" href="${BASE}/">Solidtext</a><nav aria-label="Main">${NAV.map(([p, n]) => `<a href="${BASE}/${p}"${path.startsWith(p) ? ' aria-current="true"' : ''}>${n}</a>`).join('')}<a href="${REPO}">GitHub</a></nav></header>
<main id="main" class="wrap">
${body}
</main>
<footer class="foot"><p>© 2027 Milan Tošić, MIT license. Alpha version: the language can still change.</p><nav aria-label="Footer"><a href="${BASE}/sr/" lang="sr-Latn" hreflang="sr-Latn">Uputstvo na srpskom</a><a href="${BASE}/privacy/">Privacy</a><a href="mailto:kontakt@toske.gradovi.rs">kontakt@toske.gradovi.rs</a></nav></footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
  put(path.endsWith('.html') ? path : path + 'index.html', html);
  if (index) map.push(url);
}
const crumbs = (...list) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: list.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}/${path}` })) });
const side = (title, list, current) => `<aside class="side"><details><summary>${title}</summary><h2>${title}</h2><ol>${list.map((l, i) => `<li><a href="${BASE}/${l.path}"${l.path === current ? ' aria-current="page"' : ''}${l.lang ? ` lang="${l.lang}"` : ''}>${title === 'Lessons' ? i + 1 + '. ' : ''}${esc(l.title)}</a></li>`).join('')}</ol></details></aside>`;

rmSync(out, { recursive: true, force: true });
put('img/share.png', renderPNG(text('examples/pipework.solid'), { width: 1200, height: 630 }));

lessons.forEach((l, i) => {
  const before = lessons[i - 1], after = lessons[i + 1];
  const turn = `<nav class="turn" aria-label="Lessons">${before ? `<a class="btn" href="${BASE}/${before.path}">Previous: ${esc(before.title)}</a>` : '<span></span>'}${after ? `<a class="btn main" href="${BASE}/${after.path}">Next: ${esc(after.title)}</a>` : `<a class="btn main" href="${BASE}/examples/">Next: Examples</a>`}</nav>`;
  write(l.path, { title: l.title, description: l.description, markdown: l.file, data: crumbs(['Solidtext', ''], ['Learn', 'learn/'], [l.title, l.path]), body: `<div class="doc">${side('Lessons', lessons, l.path)}<div>${page(l.source, l)}${turn}</div></div>` });
});
const steps = list => `<ol class="steps">${list.map((l, i) => `<li><a href="${BASE}/${l.path}"${l.lang ? ` lang="${l.lang}"` : ''}>${list === lessons ? i + 1 + '. ' : ''}${esc(l.title)}</a><span${l.lang ? ` lang="${l.lang}"` : ''}>${esc(l.about)}</span></li>`).join('')}</ol>`;
write('learn/', { title: 'Learn Solidtext: 3D models from text in ten lessons', description: 'Learn the Solidtext language in ten short lessons. Every lesson has complete programs, a picture of the result and a button that opens it in the editor.', data: crumbs(['Solidtext', ''], ['Learn', 'learn/']),
  body: `<h1>Learn Solidtext in ten lessons</h1><p>Start at the first lesson, even if you have never written code. Each one adds a few words of the language. Every program is complete: open it in the editor, change a number and watch the model.</p>${steps(lessons)}<h2>Look things up</h2>${steps(REFERENCE)}` });

const hreflang = ['guide/', 'sr/'].map((p, i) => `<link rel="alternate" hreflang="${i ? 'sr-Latn' : 'en'}" href="${SITE}/${p}">\n`).join('');
for (const r of REFERENCE) write(r.path, { ...r, title: r.path === 'guide/' ? 'Solidtext quick guide' : r.path === 'sr/' ? 'Solidtext uputstvo na srpskom' : 'Solidtext ' + r.title.replace('Language', 'language').replace('Errors', 'errors').replace('Command', 'command'), markdown: r.file, alternates: /^(guide|sr)\//.test(r.path) ? hreflang : '', data: crumbs(['Solidtext', ''], [r.title, r.path]),
  body: `<div class="doc">${side('Reference', REFERENCE, r.path)}<div>${page(text(r.file), r)}</div></div>` });

const examples = [...text('docs/examples.md').matchAll(/^\| \[([\w-]+)\.solid\]\(([^)]+)\) \| (.+) \|$/gm)].map(([, name, link, about]) => ({ name, about, file: new URL(link, 'file:///docs/').pathname.slice(1) }));
const title = name => name.replace(/-(pro|visual|5000)$/, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
const card = ({ name, about, file }, details) => { const source = text(file), short = source.length < 12000; return `<article>${img(picture(source, 720, 480))}<h${details ? 2 : 3}>${title(name)}</h${details ? 2 : 3}><p>${esc(about).replace(/`([^`]+)`/g, '<code>$1</code>')}.</p>${details ? `<details><summary>Show the code</summary><pre tabindex="0"><code>${paint(source)}</code></pre></details>` : ''}<div class="acts"><a class="btn main" href="${openLink(source)}">Open in the editor</a>${details && short ? '<button class="btn" type="button" data-copy>Copy code</button>' : ''}</div></article>`; };
write('examples/', { title: 'Solidtext examples: 3D models with code', description: 'Complete Solidtext programs with pictures: furniture, a flange, an enclosure, a kitchen configurator, pipework, a locomotive and an arena with 5,000 seats.', markdown: 'docs/examples.md', data: crumbs(['Solidtext', ''], ['Examples', 'examples/']),
  body: `<h1>Examples to start from</h1><p>Find the closest one, open it and change it. The pictures are made from exactly this code.</p><div class="gallery">${examples.map(e => card(e, true)).join('')}</div>` });

const hero = text('examples/pipework.solid'), first = /```solidtext\n([\s\S]*?)```/.exec(text('README.md'))[1];
write('', { title: 'Solidtext: a text language for parametric 3D models', description: 'Write a 3D model as a few lines of text and get closed solids as GLB or STL, with sliders for every size. Free, open source, with ten lessons.',
  data: { '@context': 'https://schema.org', '@type': 'SoftwareSourceCode', name: 'Solidtext', description: 'A small text language for parametric 3D models.', codeRepository: REPO, url: SITE + '/', license: 'https://opensource.org/license/mit', programmingLanguage: 'JavaScript', author: { '@type': 'Person', name: 'Milan Tošić', url: 'https://toske.gradovi.rs' } },
  body: `<div class="intro"><div><h1>3D models, written as text</h1><p>Solidtext is a small language. You write shapes, sizes and repeats, and get closed solids for the web, Blender or a 3D printer. Change a number and the whole model follows.</p><div class="go"><a class="btn main" href="${BASE}/learn/first-part/">Start the first lesson</a><a class="btn" href="${BASE}/editor/">Open the editor</a></div></div>${img({ ...picture(hero, 1280, 800), alt: 'Pumping skid with bent pipes, flanges, a valve and supports, made from one Solidtext program' }, true)}</div>
<h2>A whole table in nine lines</h2><p>The legs are one line inside a <code>repeat</code>. <code>width</code> is a parameter, so the editor shows a slider for it.</p>${page('```solidtext\n' + first + '```\n', { file: 'README.md' })}
<h2>Ten lessons, from a board to glass and steel</h2>${steps(lessons)}
<h2>Look things up</h2>${steps(REFERENCE)}
<h2>It tells you what is wrong</h2><p>A hole past an edge, a missing unit or a bend that does not fit is refused before anything is drawn, with the place and a repair.</p><pre class="text" tabindex="0"><code>plate.solid:3:11 G_PROFILE Hole 0 crosses or touches the outer contour.
  Hint: Hole 0 fits with a radius of at most 49.99mm, or move it away.</code></pre>
<h2>Use it with an AI assistant</h2><p>Give your assistant the <a href="${SITE}/docs/language.md">language page as plain text</a> and describe what you need. Assistants that read the web can start from <a href="${SITE}/llms.txt">llms.txt</a>. A Solidtext program can only describe shapes: it cannot run scripts or reach files or the network.</p>
<h2>What people make with it</h2><div class="gallery">${examples.filter(e => /kitchen|flange|arena|locomotive|enclosure|bookshelf/.test(e.name)).map(e => card(e)).join('')}</div>
<h2>What it does not do yet</h2><p>Solidtext is in alpha. Overlapping parts are not merged into one solid, there are no textures, and GLB files cannot be imported. It does not replace CAD in certified engineering work.</p>` });

write('privacy/', { title: 'Privacy on the Solidtext site', description: 'What the Solidtext site stores: no accounts, no cookies and no analytics. How the editor keeps a draft in your browser, and what the host logs.', body: `<h1>Privacy</h1><p>In effect from 1 January 2027. The site is run by Milan Tošić, <a href="mailto:kontakt@toske.gradovi.rs">kontakt@toske.gradovi.rs</a>.</p>
<h2>What we collect</h2><p>Nothing. The site has no accounts, forms, cookies, analytics or content from other sites.</p>
<h2>What stays in your browser</h2><p>The editor keeps your draft in the storage of your own browser, so it is still there next time. It is not sent anywhere. Delete it with <b>Delete my draft</b> in the editor. A copied link contains the whole model after the # sign; browsers do not send that part to the server, but anyone who has the link can open the model.</p>
<h2>What the host records</h2><p>The site is hosted on GitHub Pages. GitHub logs the IP addresses of visitors for security, under its own <a href="https://docs.github.com/site-policy/privacy-policies/github-privacy-statement">privacy statement</a>. We do not receive those logs.</p>
<h2>If you write to us</h2><p>We use your email address and message only to answer you, and delete them when they are no longer needed. You can ask to see, correct or delete them, and you can complain to the data protection authority of your country.</p>` });
write('404.html', { title: 'Page not found', description: 'This page does not exist.', index: false, body: `<h1>This page does not exist</h1><p>The address may have changed. Start from the lessons or open the editor.</p><div class="go"><a class="btn main" href="${BASE}/learn/">Lessons</a><a class="btn" href="${BASE}/editor/">Editor</a></div>` });

execFileSync(process.execPath, [fileURLToPath(new URL('web/build.mjs', root)), SITE + '/editor', fileURLToPath(new URL('editor/index.html', out))], { stdio: 'inherit' });
map.push(SITE + '/editor/');
// Plain text copies keep the folders of the repository, so their own links work too.
for (const dir of ['docs', 'examples']) cpSync(new URL(dir, root), new URL(dir, out), { recursive: true });
// The index for language models has one source, with addresses on GitHub.
put('llms.txt', text('llms.txt').replaceAll(/https:\/\/raw\.githubusercontent\.com\/UnlimitedEdition\/solidtext\/main\/((?:docs|examples)\/)/g, SITE + '/$1'));
const day = new Date().toISOString().slice(0, 10);
put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${map.map(u => `<url><loc>${u}</loc><lastmod>${day}</lastmod></url>`).join('\n')}\n</urlset>\n`);
put('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
put('.nojekyll', '');
console.log(map.length, 'pages,', pictures.size, 'pictures');
