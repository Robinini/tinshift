// Vite plugin, dev server only: lets the editor save a demo's points.json and
// config.json straight into site/public/demos/<id>/ ("Save to repo" button).
// Not part of the built site.
import { writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** @return {import('vite').Plugin} */
export function saveDemoPlugin() {
  return {
    name: 'tinshift-save-demo',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__save-demo', (req, res) => {
        const m = /^\/([\w-]+)\/(points|config)\.json$/.exec(req.url ?? '');
        const dir = m && resolve(import.meta.dirname, '../public/demos', m[1]);
        if (req.method !== 'POST' || !m || !existsSync(dir)) {
          res.statusCode = 400;
          return res.end('Only POST /__save-demo/<existing demo id>/(points|config).json');
        }
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          try {
            const data = JSON.parse(body);
            writeFileSync(resolve(dir, `${m[2]}.json`), JSON.stringify(data, null, 1) + '\n');
            res.end('saved');
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e));
          }
        });
      });
    },
  };
}
