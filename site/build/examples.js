// Vite plugin: OpenLayers-style example pages.
//
// An example is two files, examples/<id>.html and examples/<id>.js. The HTML
// holds only what the example needs (title, description, tags, a <style>, the
// markup and the script tag). This plugin wraps it in the site frame and
// appends the source code below the example, like the OpenLayers examples:
// main.js, a standalone index.html and a package.json.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import xml from 'highlight.js/lib/languages/xml';
import json from 'highlight.js/lib/languages/json';

hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('json', json);

const root = resolve(import.meta.dirname, '..');
const version = (/** @type {string} */ pkg) => {
  const dir = { tinshift: '../packages/tinshift', '@robinini/tinmap': '../packages/tinmap' }[pkg];
  const file = dir ? resolve(root, dir, 'package.json') : resolve(root, '../node_modules', pkg, 'package.json');
  return `^${JSON.parse(readFileSync(file, 'utf8')).version}`;
};

const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const meta = (/** @type {string} */ html, /** @type {string} */ name) => html.match(new RegExp(`<meta name="${name}" content="([^"]*)"`))?.[1];

/** Remove the common leading indentation. */
function dedent(/** @type {string} */ s) {
  const lines = s.replace(/^\s*\n|\s+$/g, '').split('\n');
  const n = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(n)).join('\n');
}

const indent = (/** @type {string} */ s, /** @type {string} */ pad) => s.split('\n').map((l) => (l ? pad + l : l)).join('\n');

/**
 * @param {string} html The example page as written.
 * @param {string} file Its path.
 */
export function renderExample(html, file) {
  const id = basename(file, '.html');
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? id;
  const description = meta(html, 'description') ?? '';
  const tags = (meta(html, 'tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const theme = meta(html, 'theme');
  // Demo data folder for the editor link (default: same id as the example).
  const demo = meta(html, 'demo') ?? id;
  const editable = existsSync(resolve(root, 'public/demos', demo, 'config.json'));
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const scriptSrc = html.match(/<script type="module" src="([^"]+)"><\/script>/)?.[1];
  const body = html.match(/<body>([\s\S]*)<\/body>/)?.[1] ?? '';
  const markup = dedent(body.replace(/\s*<script[^>]*><\/script>\s*/g, '\n'));
  const js = readFileSync(resolve(dirname(file), scriptSrc), 'utf8').trim();

  // What a user would need to run it on their own.
  const usesLeaflet = /from 'leaflet|from "leaflet/.test(js);
  const cssLinks = usesLeaflet ? ['node_modules/leaflet/dist/leaflet.css'] : /from 'ol\//.test(js) ? ['node_modules/ol/ol.css'] : [];
  const standalone = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8">',
    `    <title>${title}</title>`,
    ...cssLinks.map((h) => `    <link rel="stylesheet" href="${h}">`),
    ...(style.trim() ? ['    <style>', indent(dedent(style), '      '), '    </style>'] : []),
    '  </head>',
    '  <body>',
    indent(markup, '    '),
    '    <script type="module" src="main.js"></script>',
    '  </body>',
    '</html>',
  ].join('\n');
  const deps = {};
  for (const m of js.matchAll(/from '((?:@[^/']+\/)?[^/']+)/g)) deps[m[1]] = version(m[1]);
  const pkg = JSON.stringify(
    { name: id, dependencies: Object.fromEntries(Object.entries(deps).sort()), devDependencies: { vite: '^7.0.0' }, scripts: { start: 'vite', build: 'vite build' } },
    null,
    2,
  );

  const code = (/** @type {string} */ name, /** @type {string} */ text, /** @type {string} */ lang) => `
      <div class="source">
        <div class="source-heading"><span>${name}</span><button type="button" class="copy" data-copy="${name}">Copy</button></div>
        <pre><code class="hljs language-${lang}" data-name="${name}">${hljs.highlight(text, { language: lang }).value}</code></pre>
      </div>`;

  const favicon = theme === 'tube' ? ROUNDEL : LOGO;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" href="${favicon}" />
    <title>${title} – tinshift examples</title>
    <script type="module" src="../src/example-page.js"></script>
    <style>${style}</style>
  </head>
  <body class="example${theme ? ` theme-${theme}` : ''}">
    <header class="navbar">
      <a class="brand" href="../">tinshift</a><a class="version" href="https://github.com/Robinini/tinshift/releases" title="Release">v%VITE_VERSION%</a>
      <nav><a href="../">Examples</a><a href="../editor.html">Editor</a><a href="https://github.com/Robinini/tinshift">GitHub</a></nav>
    </header>
    <main class="container">
      <h4 class="title">${title}</h4>
      <p class="tags">${tags.map((t) => `<span class="badge">${esc(t)}</span>`).join('')}</p>
      <p class="description">${description}</p>${
        editable ? `\n      <p class="edit-link"><a href="../editor.html?d=${demo}" title="Open this example's control points in the editor">✎ Edit points</a></p>` : ''
      }
      <div class="example-body">
${indent(markup, '        ')}
      </div>
${/id="triangles"/.test(markup) && meta(html, 'triangles-help') !== 'off' ? TRIANGLES_HELP : ''}
      <section class="sources">${code('main.js', js, 'javascript')}${code('index.html', standalone, 'xml')}${code('package.json', pkg, 'json')}
      </section>
    </main>
    <script type="module" src="${scriptSrc}"></script>
  </body>
</html>`;
}

const README = 'https://github.com/Robinini/tinshift/blob/main/packages/tinmap/README.md#red-folded-triangles';
export const TRIANGLES_HELP = `
      <details class="help">
        <summary>What are the red triangles?</summary>
        <p>
          "Triangles" shows the triangulated network (TIN) between the control points. A triangle is
          <strong>red when it is folded</strong>: its three points go round the other way in the other picture,
          so there the triangles overlap. Schematics (lines straightened, stations re-spaced) and photos of a
          3D scene from different angles fold naturally. On maps and flat pictures a fold usually means a
          misplaced point.
        </p>
        <p>
          Overlapping triangles would make the way back ambiguous: PROJ notes that otherwise "which triangle will
          be selected is unspecified" (<a href="https://proj.org/en/stable/operations/transformations/tinshift.html#constraints-on-the-triangulation">PROJ tinshift,
          constraints on the triangulation</a>). So when a link folds, tinmap uses a second triangulation,
          built on the other picture's points, for the way back. Both directions stay unambiguous, but there
          they are no longer exact inverses. <a href="${README}">More in the tinmap README</a>.
        </p>
      </details>`;

const svgIcon = (/** @type {string} */ svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const ROUNDEL = svgIcon('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="#dc241f" stroke-width="3"/></svg>');
const LOGO = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 13 7 3l7 7z" fill="#00aaff" stroke="#333" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 3 9 13M2 13l12-3" stroke="#333" stroke-width="1"/></svg>',
);
export const SITE_ICON = LOGO;

/** @return {import('vite').Plugin} */
export function examplesPlugin() {
  return {
    name: 'tinshift-examples',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!/[\\/]examples[\\/][^\\/]+\.html$/.test(ctx.filename)) return html;
        return renderExample(html, ctx.filename);
      },
    },
    handleHotUpdate({ file, server }) {
      if (/[\\/]examples[\\/]/.test(file)) server.ws.send({ type: 'full-reload' });
    },
  };
}
