// Generic demo page: demo.html?d=<id>[&only=<spaceId>]
import 'ol/ol.css';
import './style.css';
import { Tinmap, watchGeolocation } from '@robinini/tinmap';
import { addWarpedLayer } from '@robinini/tinmap/ol';
import { DomSpace } from '@robinini/tinmap/dom';
import { loadDemo, createPanel, createOlSpace, h, resolveUrl } from './lib.js';

const params = new URLSearchParams(location.search);
const demoId = params.get('d') ?? 'london';
const only = params.get('only');

const header = document.querySelector('header.top');
const toolbar = document.querySelector('.toolbar');
const panels = /** @type {HTMLElement} */ (document.querySelector('.panels'));
const footer = document.querySelector('.attribution');

main().catch((e) => {
  console.error(e);
  panels.replaceWith(h('div', { className: 'notice' }, h('h2', {}, 'Could not load this demo'), h('p', {}, String(e.message ?? e))));
});

async function main() {
  const { config, points, overlays, base } = await loadDemo(demoId);
  document.title = `${config.title} – tinshift`;
  header.querySelector('h1').textContent = config.title;
  header.querySelector('p').textContent = config.description ?? '';
  footer.innerHTML = config.attribution ?? '';

  if (config.status === 'needs-data' && !Object.keys(points).length) {
    toolbar.remove();
    panels.replaceWith(
      h(
        'div',
        { className: 'notice' },
        h('h2', {}, 'Demo data coming soon'),
        h('p', {}, config.needs ?? 'This demo is waiting for its images and control points.'),
        h('p', {}, 'Control points can be created with the ', h('a', { href: `editor.html?d=${demoId}` }, 'editor'), '.'),
      ),
    );
    return;
  }

  if (config.layout === 'gallery') return gallery(config, points, base);
  if (!only) toolbar.append(h('span', { className: 'tag lib', title: 'This page uses OpenLayers. See also the Leaflet and plain HTML versions.' }, 'OpenLayers'));

  if (only) {
    panels.classList.add('single');
    header.remove();
    toolbar.remove();
  }
  if (config.spaces.length > 2) panels.classList.add('many');

  // Spaces (hidden ones are still needed to transform positions from other windows).
  // All panels first, so the layout is final before the maps measure it.
  const scaleEls = {};
  const views = config.spaces.map((sc) => {
    const { panel, view, scale } = createPanel(panels, sc, { popout: only ? undefined : `demo.html?d=${demoId}&only=${sc.id}` });
    if (only && sc.id !== only) panel.classList.add('hidden');
    scaleEls[sc.id] = scale;
    return view;
  });
  const spaces = await Promise.all(config.spaces.map((sc, i) => createOlSpace(sc, views[i], base)));

  const tm = new Tinmap({
    spaces,
    controlPoints: points,
    fallbackStrategy: config.fallbackStrategy ?? 'nearest_side',
    circle: config.circle && config.circle.on !== false ? { radius: config.circle.radius, mode: config.circle.mode ?? 'affine', style: config.circle.style } : null,
    channel: `tinmap-${demoId}`,
  });
  window.tinmap = tm; // for the console and the e2e tests
  const overlayOptions = (o) => ({ from: o.from, geojson: o.geojson, to: o.to, style: o.style, styles: o.styles, densify: o.densify, inSource: o.inSource });
  for (const o of overlays) if (o.on !== false) tm.addOverlay(o.url, overlayOptions(o));
  if (only) return;

  // Overlays with a label get a switch (config "on": false = off until ticked).
  for (const o of overlays) {
    if (!o.label) continue;
    const cb = h('input', { type: 'checkbox', checked: o.on !== false });
    cb.addEventListener('change', () => (cb.checked ? tm.addOverlay(o.url, overlayOptions(o)) : tm.removeOverlay(o.url)));
    toolbar.append(h('label', { title: o.title ?? '' }, cb, o.label));
  }

  // --- Toolbar ---------------------------------------------------------
  const status = h('span', { className: 'status' });

  // Search control points by name.
  const names = new Map();
  for (const [id, p] of Object.entries(points)) if (p.name && !names.has(p.name)) names.set(p.name, id);
  if (names.size) {
    const list = h('datalist', { id: 'names' }, ...[...names.keys()].sort().map((n) => h('option', { value: n })));
    const input = h('input', { type: 'search', placeholder: 'Find…', list: 'names', 'aria-label': 'Find a place' });
    input.addEventListener('change', () => {
      const id = names.get(input.value);
      if (!id) return;
      const p = points[id];
      const sc = config.spaces.find((s) => p[s.id]);
      tm.pointAtData(sc.id, p[sc.id], 'search', { reveal: true });
    });
    toolbar.append(h('label', {}, input), list);
  }

  // Circle (e.g. 5 minutes walk).
  if (config.circle) {
    const label = config.circle.label ?? 'Circle';
    const on = h('input', { type: 'checkbox', checked: config.circle.on !== false });
    const radius = h('input', { type: 'range', min: 50, max: config.circle.max ?? 3000, step: 50, value: config.circle.radius });
    const radiusText = h('span', {}, `${config.circle.radius} m`);
    const mode = h('select', {}, h('option', { value: 'affine' }, 'ellipse (local scale)'), h('option', { value: 'exact' }, 'exact shape'));
    mode.value = config.circle.mode ?? 'affine';
    const update = () => {
      tm.circle = on.checked ? { radius: Number(radius.value), mode: mode.value, style: config.circle.style } : null;
      radiusText.textContent = `${radius.value} m`;
      tm.refresh();
    };
    on.addEventListener('change', update);
    radius.addEventListener('input', update);
    mode.addEventListener('change', update);
    toolbar.append(h('label', {}, on, label), h('label', {}, radius, radiusText), mode);
  }

  // Mesh.
  const mesh = h('input', { type: 'checkbox' });
  mesh.addEventListener('change', () => {
    tm.hideMeshes();
    if (mesh.checked) for (const s of spaces.slice(1)) tm.showMesh(spaces[0].id, s.id);
  });
  toolbar.append(h('label', { title: 'Show the triangles between control points. Red ones are folded (mirrored between the two pictures): expected on schematics and 3D scenes, otherwise check the points.' }, mesh, 'Triangles'));

  // Warped map layers.
  for (const w of config.warp ?? []) {
    const img = tm.getSpace(w.image);
    const map = tm.getSpace(w.map);
    if (!img || !map) continue;
    let handle = null;
    const cb = h('input', { type: 'checkbox' });
    cb.addEventListener('change', () => {
      if (cb.checked) handle = addWarpedLayer(tm, img, map, { opacity: w.opacity ?? 0.5 });
      else handle?.remove();
    });
    toolbar.append(h('label', { title: `Bend ${map.name} to fit ${img.name}` }, cb, `${map.name} warped onto ${img.name}`));
  }

  // Geolocation.
  if (config.geolocation !== false && spaces.some((s) => s.geographic)) {
    let handle = null;
    const btn = h('button', {}, '📍 My location');
    btn.addEventListener('click', () => {
      if (handle) {
        handle.stop();
        handle = null;
        btn.textContent = '📍 My location';
        status.textContent = '';
        return;
      }
      btn.textContent = 'Stop location';
      status.textContent = 'Locating…';
      handle = watchGeolocation(tm, {
        onPosition: (pos, inside) => {
          status.textContent = inside
            ? `Your location (±${Math.round(pos.coords.accuracy)} m)`
            : 'You are outside the area covered by this demo.';
        },
        onError: (err) => (status.textContent = `Location unavailable: ${err.message}`),
      });
    });
    toolbar.append(btn);
  }
  toolbar.append(status);

  // Local scale readout: on each non-geographic space, how much larger or
  // smaller this place is drawn than on average, compared to the map.
  const ref = spaces.find((s) => s.geographic) ?? spaces[0];
  tm.addEventListener('position', (e) => {
    const { origin, coordinates } = e.detail;
    if (origin !== 'pointer' && origin !== 'search') return;
    const c = coordinates[ref.id];
    for (const s of spaces) {
      const el = scaleEls[s.id];
      const sc = c && s !== ref ? tm.localScale(ref.id, s.id, c) : null;
      const avg = sc ? tm.averageScale(ref.id, s.id) : null;
      if (!sc || !avg) {
        el.textContent = '';
        continue;
      }
      const rel = Math.sqrt(sc.areaScale) / avg;
      const aniso = sc.major / sc.minor;
      el.textContent =
        (rel > 1.1 ? `×${rel.toFixed(1)} enlarged here` : rel < 1 / 1.1 ? `×${(1 / rel).toFixed(1)} reduced here` : 'average scale here') +
        (aniso > 1.25 ? `, stretched ${aniso.toFixed(1)}:1` : '');
      el.title =
        `Compared with ${ref.name}, relative to the average scale of the whole picture: ` +
        `x ×${(sc.scaleX / avg).toFixed(2)}, y ×${(sc.scaleY / avg).toFixed(2)}, area ×${(rel * rel).toFixed(2)}.`;
    }
  });
}

/**
 * Pictures side by side at a fixed size (no zoom, no map), linked with
 * DomSpace. A position is shown only in the pictures that cover it.
 * @param {*} config
 * @param {*} points
 * @param {string} base
 */
async function gallery(config, points, base) {
  toolbar.append(
    h('span', { className: 'tag lib', title: 'Plain <img> elements linked with tinmap/dom (DomSpace)' }, 'no map library'),
    h('span', { className: 'status' }, 'Move the pointer over (or tap) any picture.'),
  );
  panels.className = 'shots';
  const imgs = config.spaces.map((sc) => {
    const img = h('img', { src: resolveUrl(sc.url, base), alt: sc.title ?? sc.id, draggable: 'false' });
    panels.append(h('figure', { className: 'shot', 'data-space': sc.id }, img, h('figcaption', {}, sc.title ?? sc.id)));
    return img;
  });
  await Promise.all(imgs.map((img) => img.decode()));
  const spaces = config.spaces.map((sc, i) => new DomSpace({ id: sc.id, name: sc.title, element: imgs[i], size: sc.size }));
  const tm = new Tinmap({
    spaces,
    controlPoints: points,
    fallbackStrategy: config.fallbackStrategy ?? 'none',
    channel: `tinmap-${demoId}`,
  });
  window.tinmap = tm; // for the console and the e2e tests
}
