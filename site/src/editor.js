// Control point editor: editor.html[?d=<demo id>]
import 'ol/ol.css';
import './style.css';
import Translate from 'ol/interaction/Translate.js';
import { toLonLat } from 'ol/proj.js';
import { Tinmap } from 'tinmap';
import { loadDemo, createPanel, createOlSpace, h } from './lib.js';

const params = new URLSearchParams(location.search);
const demoId = params.get('d');
const STORE = `tinmap-editor:${demoId ?? 'new'}`;

const toolbar = document.querySelector('.toolbar');
const panels = /** @type {HTMLElement} */ (document.querySelector('.panels'));
const side = document.querySelector('.side');

/** Project state. Space configs; image files picked locally get object URLs. */
let config = { title: 'My tinmap', spaces: [], points: 'points.json', fallbackStrategy: 'nearest_side' };
/** @type {Object<string, string>} spaceId -> object URL for local files */
const localFiles = {};
let base = './';
/** @type {Tinmap} */
let tm;
/** @type {Array<*>} */
let spaces = [];
let activeId = null;
let editMode = true;
let showLabels = false;
/** @type {Array<string>} */
const undoStack = [];

// ---------------------------------------------------------------------------
// Loading and saving

async function start() {
  let points = {};
  const saved = localStorage.getItem(STORE);
  if (demoId) {
    const demo = await loadDemo(demoId);
    config = demo.config;
    points = demo.points;
    base = demo.base;
  }
  if (saved) {
    try {
      const s = JSON.parse(saved);
      if (confirm('Continue with the work saved in this browser? (Cancel loads the original.)')) {
        config = s.config;
        points = s.points;
      }
    } catch {
      /* ignore */
    }
  }
  await rebuild(points);
}

function save() {
  localStorage.setItem(STORE, JSON.stringify({ config: exportConfig(), points: tm.getControlPoints() }));
}

function snapshot() {
  undoStack.push(JSON.stringify(tm.getControlPoints()));
  if (undoStack.length > 100) undoStack.shift();
}

function undo() {
  const s = undoStack.pop();
  if (!s) return;
  tm.setControlPoints(JSON.parse(s));
  afterChange(false);
}

/** Config for export, with the current map views. */
function exportConfig() {
  const c = structuredClone(config);
  for (const sc of c.spaces) {
    const space = tm?.getSpace(sc.id);
    if (sc.type === 'map' && space) {
      const v = space.map.getView();
      sc.center = toLonLat(v.getCenter(), v.getProjection()).map((x) => +x.toFixed(5));
      sc.zoom = +v.getZoom().toFixed(2);
    }
  }
  return c;
}

/** @param {string} name @param {*} data */
function download(name, data) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------------------
// Building the spaces

/** @param {*} points */
async function rebuild(points) {
  tm?.dispose();
  for (const s of spaces) s.dispose();
  panels.replaceChildren();
  const created = config.spaces.map((sc) => createPanel(panels, sc));
  panels.classList.toggle('many', config.spaces.length > 2);
  spaces = await Promise.all(
    config.spaces.map((sc, i) => {
      const conf = localFiles[sc.id] ? { ...sc, url: localFiles[sc.id] } : sc;
      // Missing image (e.g. a demo still waiting for its data): show an
      // empty space so points can still be edited, and say so.
      return createOlSpace(conf, created[i].view, base).catch(() => {
        created[i].scale.textContent = `image not found: ${sc.url} (add it under Project)`;
        created[i].scale.classList.add('warn');
        return createOlSpace({ ...conf, size: sc.size ?? [1000, 750] }, created[i].view, base);
      });
    }),
  );
  tm = new Tinmap({ spaces, controlPoints: points, fallbackStrategy: config.fallbackStrategy ?? 'nearest_side' });
  window.tinmap = tm;
  for (const s of spaces) setupSpace(s);
  renderToolbar();
  afterChange(false);
}

/** Click to place, drag to move. */
function setupSpace(space) {
  space.map.on('singleclick', (e) => {
    if (!editMode) return;
    // Clicking an existing point selects it; elsewhere places the active one.
    const hit = space.map.forEachFeatureAtPixel(e.pixel, (f) => f.get('pid'), {
      layerFilter: (l) => l === space.layer,
      hitTolerance: 4,
    });
    if (hit) {
      activeId = hit;
      afterChange(false);
      return;
    }
    if (!activeId) newPoint();
    snapshot();
    tm.setControlPoint(activeId, space.id, space.toData(e.coordinate).map(round));
    afterChange();
  });
  const translate = new Translate({
    layers: [space.layer],
    filter: (f) => editMode && (f.get('tinmap:key') === 'cp' || f.get('tinmap:key') === 'cp-active'),
    hitTolerance: 4,
  });
  let startCoord = null;
  translate.on('translatestart', (e) => {
    startCoord = e.features.item(0).getGeometry().getCoordinates().slice();
  });
  translate.on('translateend', (e) => {
    const f = e.features.item(0);
    const c = f.getGeometry().getCoordinates();
    if (startCoord && c[0] === startCoord[0] && c[1] === startCoord[1]) return; // a click, not a drag
    snapshot();
    activeId = f.get('pid');
    tm.setControlPoint(activeId, space.id, space.toData(c).map(round));
    afterChange();
  });
  space.map.addInteraction(translate);
}

/** @param {number} v */
function round(v) {
  return Math.abs(v) < 400 && !Number.isInteger(v) ? +v.toFixed(6) : +v.toFixed(3);
}

// ---------------------------------------------------------------------------
// Points

function nextId() {
  let i = tm.points.size + 1;
  while (tm.points.has(`p${i}`)) i++;
  return `p${i}`;
}

function newPoint() {
  activeId = nextId();
  tm.setControlPoint(activeId, spaces[0].id, null, '');
  renderSide();
}

/** Redraw control points, side panel; save. */
function afterChange(persist = true) {
  for (const s of spaces) {
    const features = [];
    let active = null;
    for (const [pid, c] of s.controlPoints) {
      const name = tm.points.get(pid)?.name;
      const f = { type: 'Feature', properties: { pid, name: showLabels ? name || pid : undefined }, geometry: { type: 'Point', coordinates: c } };
      if (pid === activeId) active = { ...f, properties: { pid, name: name || pid } };
      else features.push(f);
    }
    s.draw('cp', { type: 'FeatureCollection', features }, { color: '#0019a8', fill: 'rgba(255,255,255,0.8)', radius: 4, width: 2, zIndex: 5 });
    s.draw('cp-active', active ? { type: 'FeatureCollection', features: [active] } : null, {
      color: '#ff7a00',
      fill: 'rgba(255,122,0,0.35)',
      radius: 8,
      width: 3,
      zIndex: 6,
    });
  }
  renderSide();
  if (persist) save();
}

// ---------------------------------------------------------------------------
// UI

function renderToolbar() {
  toolbar.replaceChildren();
  const mode = h('select', { 'aria-label': 'Mode' }, h('option', { value: 'edit' }, 'Edit points'), h('option', { value: 'test' }, 'Test (pointer only)'));
  mode.value = editMode ? 'edit' : 'test';
  mode.addEventListener('change', () => (editMode = mode.value === 'edit'));

  const labels = h('input', { type: 'checkbox', checked: showLabels });
  labels.addEventListener('change', () => {
    showLabels = labels.checked;
    afterChange(false);
  });

  const mesh = h('input', { type: 'checkbox' });
  mesh.addEventListener('change', () => {
    tm.hideMeshes();
    if (mesh.checked) for (const s of spaces.slice(1)) tm.showMesh(spaces[0].id, s.id);
  });

  const pairSel = h('select', { 'aria-label': 'Pair for TIN export' });
  for (let i = 0; i < spaces.length; i++) {
    for (let j = i + 1; j < spaces.length; j++) {
      pairSel.append(h('option', { value: `${spaces[i].id}|${spaces[j].id}` }, `${spaces[i].id} → ${spaces[j].id}`));
    }
  }

  toolbar.append(
    mode,
    h('button', { className: 'primary', onclick: () => newPoint(), title: 'N' }, '+ New point'),
    h('button', { onclick: undo, title: 'Ctrl+Z' }, 'Undo'),
    h('label', {}, labels, 'Labels'),
    h('label', {}, mesh, 'Triangles'),
    h('span', { className: 'status' }, 'Export:'),
    h('button', { onclick: () => download('points.json', { points: tm.getControlPoints() }) }, 'points.json'),
    h('button', { onclick: () => download('config.json', exportConfig()) }, 'config.json'),
    pairSel,
    h(
      'button',
      {
        title: 'PROJ TIN JSON (usable with +proj=tinshift and the tinshift package)',
        onclick: () => {
          const [a, b] = pairSel.value.split('|');
          const link = tm.getLink(a, b);
          if (!link) return alert('These two need at least 3 shared points.');
          const tin = structuredClone(link.tin);
          const crs = (/** @type {*} */ s) => (s.geographic ? s.projection.getCode() : undefined);
          if (crs(tm.getSpace(link.a))) tin.input_crs = crs(tm.getSpace(link.a));
          if (crs(tm.getSpace(link.b))) tin.output_crs = crs(tm.getSpace(link.b));
          tin.description = `tinmap: ${link.a} -> ${link.b}, ${link.ids.length} control points (internal coordinates; image y axis up)`;
          download(`${link.a}-${link.b}.tin.json`, tin);
        },
      },
      'TIN',
    ),
  );
}

function renderSide() {
  side.replaceChildren();
  const active = activeId ? tm.points.get(activeId) : null;

  // Active point.
  const name = h('input', { type: 'text', value: active?.name ?? '', placeholder: 'Name (e.g. Matterhorn)', 'aria-label': 'Point name' });
  name.addEventListener('change', () => {
    if (!activeId) newPoint();
    tm.setControlPoint(activeId, spaces[0].id, tm.points.get(activeId)?.coords.get(spaces[0].id) ?? null, name.value);
    afterChange();
  });
  side.append(
    h(
      'div',
      { className: 'section' },
      h('strong', {}, activeId ? `Point ${activeId}` : 'No point selected'),
      name,
      h(
        'div',
        {},
        ...spaces.map((s) =>
          h(
            'button',
            {
              disabled: !active?.coords.has(s.id),
              title: `Remove this point from ${s.name}`,
              onclick: () => {
                snapshot();
                tm.setControlPoint(activeId, s.id, null);
                afterChange();
              },
            },
            `✕ ${s.id}`,
          ),
        ),
        h(
          'button',
          {
            disabled: !activeId,
            onclick: () => {
              snapshot();
              tm.removeControlPoint(activeId);
              activeId = null;
              afterChange();
            },
          },
          'Delete',
        ),
      ),
      h('span', { className: 'status' }, editMode ? 'Click in a picture to place this point there.' : 'Test mode: clicks only move the pointer.'),
    ),
  );

  // Pair checks.
  const checks = [];
  for (let i = 0; i < spaces.length; i++) {
    for (let j = i + 1; j < spaces.length; j++) {
      const link = tm.getLink(spaces[i].id, spaces[j].id);
      const n = link?.ids.length ?? 0;
      const folds = link?.flipped.length ?? 0;
      checks.push(
        h(
          'div',
          { className: n < 3 || folds ? 'warn' : '' },
          `${spaces[i].id} ↔ ${spaces[j].id}: ${n} shared` +
            (n < 3 ? ' (need ≥ 3)' : '') +
            (folds ? `, ${folds} folded triangles (${link.tinB ? 'separate TIN per direction used' : 'check points'})` : ''),
        ),
      );
    }
  }
  side.append(h('div', { className: 'section' }, h('strong', {}, 'Links'), ...checks));

  // Points table.
  const rows = [...tm.points.entries()].map(([pid, p]) => {
    const tr = h(
      'tr',
      { className: pid === activeId ? 'active' : '' },
      h('td', {}, p.name || pid),
      ...spaces.map((s) => h('td', { className: p.coords.has(s.id) ? '' : 'missing' }, p.coords.has(s.id) ? '✓' : '–')),
    );
    tr.addEventListener('click', () => {
      activeId = pid;
      const sid = spaces.find((s) => p.coords.has(s.id))?.id;
      if (sid) tm.pointAtData(sid, p.coords.get(sid), 'search', { reveal: true });
      afterChange(false);
    });
    return tr;
  });
  side.append(
    h(
      'div',
      { className: 'list' },
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, `${tm.points.size} points`), ...spaces.map((s) => h('th', { title: s.name }, s.id)))), h('tbody', {}, ...rows)),
    ),
  );

  side.append(projectSection());
}

/** Add spaces, import points, project settings. */
function projectSection() {
  const type = h('select', {}, h('option', { value: 'image' }, 'Image'), h('option', { value: 'map' }, 'OpenStreetMap'));
  const id = h('input', { type: 'text', placeholder: 'id (e.g. photo2)', size: 10 });
  const url = h('input', { type: 'text', placeholder: 'Image URL (or pick a file)' });
  const file = h('input', { type: 'file', accept: 'image/*' });
  const add = h('button', {}, 'Add');
  add.addEventListener('click', async () => {
    const sid = id.value.trim();
    if (!/^[\w-]+$/.test(sid)) return alert('Enter an id (letters, digits, - or _).');
    const existing = config.spaces.find((s) => s.id === sid);
    if (existing && (existing.type !== 'image' || type.value !== 'image')) return alert('That id is already used.');
    /** @type {*} */
    const sc = existing ?? { id: sid, type: type.value, title: sid };
    if (existing) delete existing.size; // re-read from the new picture
    if (type.value === 'map') {
      Object.assign(sc, { center: [0, 20], zoom: 2 });
    } else if (file.files?.[0]) {
      localFiles[sid] = URL.createObjectURL(file.files[0]);
      sc.url = file.files[0].name; // copy the file next to config.json when publishing
    } else if (url.value) {
      sc.url = url.value;
    } else return alert('Give an image URL or pick a file.');
    if (!existing) config.spaces.push(sc);
    await rebuild(tm.getControlPoints());
    save();
  });

  // Import GeoJSON points (e.g. stations) into a map space.
  const gjTarget = h('select', {}, ...config.spaces.map((s) => h('option', { value: s.id }, s.id)));
  const idProp = h('input', { type: 'text', placeholder: 'id property', size: 8, value: 'id' });
  const nameProp = h('input', { type: 'text', placeholder: 'name property', size: 8, value: 'name' });
  const gjFile = h('input', { type: 'file', accept: '.json,.geojson,.svg' });
  gjFile.addEventListener('change', async () => {
    const f = gjFile.files?.[0];
    if (!f) return;
    const text = await f.text();
    snapshot();
    let n = 0;
    if (f.name.endsWith('.svg')) {
      for (const [pid, c] of Object.entries(svgPoints(text))) {
        tm.setControlPoint(pid, gjTarget.value, c);
        n++;
      }
    } else {
      for (const ft of JSON.parse(text).features ?? []) {
        if (ft.geometry?.type !== 'Point') continue;
        const pid = String(ft.properties?.[idProp.value] ?? ft.id ?? nextId());
        tm.setControlPoint(pid, gjTarget.value, ft.geometry.coordinates.slice(0, 2), ft.properties?.[nameProp.value]);
        n++;
      }
    }
    afterChange();
    alert(`${n} points imported into ${gjTarget.value}.`);
  });

  const fallback = h(
    'select',
    {},
    ...['nearest_side', 'nearest_centroid', 'none'].map((v) => h('option', { value: v }, v)),
  );
  fallback.value = config.fallbackStrategy ?? 'nearest_side';
  fallback.addEventListener('change', async () => {
    config.fallbackStrategy = fallback.value;
    await rebuild(tm.getControlPoints());
    save();
  });

  return h(
    'details',
    { className: 'section' },
    h('summary', {}, 'Project'),
    h('label', {}, 'Outside the points: ', fallback),
    h('strong', {}, 'Add a picture or map'),
    h('span', { className: 'status' }, 'Use an existing image id to replace its picture.'),
    h('div', {}, type, ' ', id),
    url,
    file,
    add,
    h('strong', {}, 'Import points'),
    h('span', { className: 'status' }, 'GeoJSON points ([lon, lat] for maps) or SVG elements with ids (circle/ellipse/rect/text centres, untransformed).'),
    h('div', {}, 'into ', gjTarget, ' ', idProp, ' ', nameProp),
    gjFile,
    h(
      'button',
      {
        onclick: () => {
          if (confirm('Forget the work saved in this browser for this project?')) {
            localStorage.removeItem(STORE);
            location.reload();
          }
        },
      },
      'Reset saved work',
    ),
  );
}

/**
 * Points from SVG elements with ids (like the original tinmap Stations.svg).
 * @param {string} text
 * @return {Object<string, Array<number>>}
 */
function svgPoints(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const out = {};
  const n = (/** @type {Element} */ e, /** @type {string} */ a) => Number(e.getAttribute(a) ?? 0);
  for (const e of doc.querySelectorAll('[id]')) {
    const tag = e.localName;
    if (tag === 'circle' || tag === 'ellipse') out[e.id] = [n(e, 'cx'), n(e, 'cy')];
    else if (tag === 'rect') out[e.id] = [n(e, 'x') + n(e, 'width') / 2, n(e, 'y') + n(e, 'height') / 2];
    else if (tag === 'text' || tag === 'use') out[e.id] = [n(e, 'x'), n(e, 'y')];
  }
  return out;
}

document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 'n') newPoint();
});

start().catch((e) => {
  console.error(e);
  panels.replaceChildren(h('div', { className: 'notice' }, h('h2', {}, 'Could not start the editor'), h('p', {}, String(e.message ?? e))));
});
