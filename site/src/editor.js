// Control point editor: editor.html[?d=<demo id>]
import 'ol/ol.css';
import './style.css';
import './editor.css';
import Translate from 'ol/interaction/Translate.js';
import { toLonLat } from 'ol/proj.js';
import { Tinmap } from '@robinini/tinmap';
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
  const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const el = document.querySelector('.saved');
  if (el) el.textContent = `Saved in this browser ${t}. Download to keep it.`;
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
  if (!config.spaces.length) panels.append(emptyState());
  const created = config.spaces.map((sc) => createPanel(panels, sc));
  panels.classList.toggle('many', config.spaces.length > 2);
  spaces = await Promise.all(
    config.spaces.map((sc, i) => {
      const conf = localFiles[sc.id] ? { ...sc, url: localFiles[sc.id] } : sc;
      // Missing image (e.g. a demo still waiting for its data): show an
      // empty space so points can still be edited, and say so.
      return createOlSpace(conf, created[i].view, base).catch(() => createOlSpace({ ...conf, size: sc.size ?? [1000, 750] }, created[i].view, base));
    }),
  );
  // Pictures that don't load (e.g. files from the computer after reopening
  // the editor, or a demo still waiting for its data): say what to do.
  spaces.forEach((space, i) => {
    const sc = config.spaces[i];
    const source = space.imageLayer?.getSource();
    if (!source) return;
    const missing = () => {
      if (created[i].view.querySelector('.placeholder')) return;
      created[i].scale.textContent = `picture not loaded: ${sc.url}`;
      created[i].scale.classList.add('warn');
      created[i].view.append(
        h(
          'div',
          { className: 'placeholder' },
          h('strong', {}, `Drop ${sc.url} here`),
          h('span', {}, 'Pictures from your computer are not saved in the browser, so after reopening the editor they have to be loaded again. Your points are still there. You can also pick the file under Project settings.'),
        ),
      );
    };
    source.on('imageloaderror', missing);
    space.map.render();
  });
  tm = new Tinmap({ spaces, controlPoints: points, fallbackStrategy: config.fallbackStrategy ?? 'nearest_side' });
  window.tinmap = tm;
  for (const s of spaces) setupSpace(s);
  renderToolbar();
  afterChange(false);
}

/** What to do on an empty project. */
function emptyState() {
  return h(
    'div',
    { className: 'placeholder empty' },
    h('strong', {}, 'Drop pictures here'),
    h('span', {}, 'Photos, scans, plans or SVGs. Or drop a config.json and points.json (e.g. from a demo folder) together with their pictures.'),
    h('span', {}, 'You can also add a picture or an OpenStreetMap map under Project settings (top right).'),
    h(
      'span',
      { className: 'note' },
      'Your points and settings are saved in this browser as you work, and come back when you reopen this page (not in private windows, and not after clearing browser data). Pictures from your computer are not saved, so drop them again. To keep your work or share it, download points.json and config.json, and keep them with your pictures.',
    ),
  );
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

/** Start a new point. The views are left as they are: the user zooms and pans. */
function newPoint() {
  activeId = nextId();
  tm.setControlPoint(activeId, spaces[0].id, null, '');
  renderSide();
}

/**
 * Suggested position (internal coordinates) of a point in a space where it
 * isn't placed yet: transformed from the space sharing the most points.
 * @param {string} pid
 * @param {*} space
 * @return {Array<number>|null}
 */
function suggestion(pid, space) {
  const p = tm.points.get(pid);
  if (!p || p.coords.has(space.id)) return null;
  let best = null;
  for (const [sid, c] of p.coords) {
    const n = tm.getLink(sid, space.id)?.ids.length ?? 0;
    if (n >= 3 && (!best || n > best.n)) best = { sid, c, n };
  }
  if (!best) return null;
  const from = tm.getSpace(best.sid);
  return tm.transform(best.sid, space.id, from.fromData(best.c), true);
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
    // Where the selected point should go in pictures it isn't placed in yet.
    const sug = activeId ? suggestion(activeId, s) : null;
    s.draw(
      'cp-suggest',
      sug ? { type: 'Feature', properties: { name: 'suggested' }, geometry: { type: 'Point', coordinates: s.toData(sug) } } : null,
      { color: '#2a9d4b', fill: 'rgba(42,157,75,0.12)', radius: 10, width: 2, dash: [4, 3], zIndex: 6 },
    );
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
      pairSel.append(h('option', { value: `${spaces[i].id}|${spaces[j].id}` }, `${spaces[i].name} → ${spaces[j].name}`));
    }
  }

  const tinParts = spaces.length > 1;
  toolbar.append(
    mode,
    h('button', { onclick: undo, title: 'Ctrl+Z' }, 'Undo'),
    h('label', {}, labels, 'Labels'),
    h('label', { title: 'Show the triangles between control points. Red ones are folded (mirrored between the two pictures).' }, mesh, 'Triangles'),
    h('span', { className: 'status' }, 'Download:'),
    h('button', { title: 'The control points. Keep it next to config.json and the pictures.', onclick: () => download('points.json', { points: tm.getControlPoints() }) }, '⤓ points.json'),
    h('button', { title: 'The project settings: pictures and maps (with their current view), fallback.', onclick: () => download('config.json', exportConfig()) }, '⤓ config.json'),
    // Dev server only (npm run dev): write straight into site/public/demos/<id>/.
    import.meta.env.DEV && demoId
      ? h(
          'button',
          {
            className: 'primary',
            title: `Write points.json and config.json into site/public/demos/${demoId}/ (only on the local dev server)`,
            onclick: async (/** @type {MouseEvent} */ e) => {
              const btn = /** @type {HTMLButtonElement} */ (e.currentTarget);
              const post = (name, data) =>
                fetch(`/__save-demo/${demoId}/${name}`, { method: 'POST', body: JSON.stringify(data) }).then((r) => {
                  if (!r.ok) throw new Error(`${name}: ${r.status}`);
                });
              try {
                await post('points.json', { points: tm.getControlPoints() });
                await post('config.json', exportConfig());
                btn.textContent = `✓ Saved to demos/${demoId}`;
              } catch (err) {
                alert(`Could not save: ${err.message}`);
              }
              setTimeout(() => (btn.textContent = 'Save to repo'), 2500);
            },
          },
          'Save to repo',
        )
      : '',
    tinParts ? pairSel : '',
    h(
      'button',
      {
        hidden: !tinParts,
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
    h('span', { className: 'status saved', title: 'Points and settings are kept in this browser (local storage). Pictures from your computer are not.' }, 'Changes are saved in this browser. Download to keep them.'),
  );
}

const FOLDS_HELP = 'https://github.com/Robinini/tinshift/blob/main/packages/tinmap/README.md#red-folded-triangles';
let projectOpen = false;
let linksOpen = false;

let lastListActive = null;

function renderSide() {
  const sideScroll = side.scrollTop;
  side.replaceChildren();
  // Project settings (what config.json holds) first, collapsed.
  side.append(projectSection());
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
        { className: 'point-buttons' },
        h('button', { className: 'primary', onclick: () => newPoint(), title: 'Start a new point (key N)' }, '+ New point'),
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
            `✕ ${s.name}`,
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
      h(
        'div',
        { className: 'legend' },
        h('span', {}, h('i', { className: 'dot cp' }), 'control point'),
        h('span', {}, h('i', { className: 'dot active' }), 'selected point (placed)'),
        h('span', { title: 'Where the triangles put the selected point in a picture it is not placed in yet. Click there to place it, or correct the position.' }, h('i', { className: 'dot suggest' }), 'suggested position (not placed yet)'),
        h('span', {}, h('i', { className: 'dot pointer' }), 'pointer, and where it maps to'),
      ),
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
          `${spaces[i].name} ↔ ${spaces[j].name}: ${n} shared` +
            (n < 3 ? ' (need ≥ 3)' : '') +
            (folds ? `, ${folds} folded triangles (${link.tinB ? 'separate TIN per direction used' : 'check points'})` : ''),
        ),
      );
    }
  }
  const anyFolds = checks.some((c) => c.textContent.includes('folded'));
  const problems = checks.filter((c) => c.classList.contains('warn')).length;
  const links = h(
    'details',
    { className: 'section links', open: linksOpen },
    h(
      'summary',
      {},
      h('strong', {}, 'Links'),
      ` ${checks.length} pair${checks.length === 1 ? '' : 's'}`,
      problems ? h('span', { className: 'warn' }, ` · ${problems} to check`) : ' · all fine',
    ),
    ...checks,
    anyFolds
      ? h(
          'span',
          { className: 'status' },
          'Folded triangles (red under "Triangles") are mirrored between the two pictures. Expected on schematics and 3D scenes; on maps and flat pictures check the points. ',
          h('a', { href: FOLDS_HELP, target: '_blank' }, 'More…'),
        )
      : '',
  );
  links.addEventListener('toggle', () => (linksOpen = links.open));
  side.append(links);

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
      afterChange(false);
      // Pan (not zoom) each view to the point, or to its suggested position.
      for (const s of spaces) {
        const c = p.coords.has(s.id) ? s.fromData(p.coords.get(s.id)) : suggestion(pid, s);
        if (c) s.reveal?.(c);
      }
    });
    return tr;
  });
  side.append(
    h(
      'div',
      { className: 'list' },
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, `${tm.points.size} points`), ...spaces.map((s) => h('th', { title: s.name, className: 'space' }, s.name)))), h('tbody', {}, ...rows)),
    ),
  );

  // Keep the list where it was; bring the selected row into view only when
  // the selection changes.
  side.scrollTop = sideScroll;
  if (activeId !== lastListActive) side.querySelector('.list tr.active')?.scrollIntoView({ block: 'nearest' });
  lastListActive = activeId;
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
      n = importGeojson(JSON.parse(text), gjTarget.value, idProp.value, nameProp.value);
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

  const details = h(
    'details',
    { className: 'section project', open: projectOpen },
    h('summary', { title: 'The settings saved in config.json: pictures and maps, and what happens outside the points' }, 'Project settings (config.json)'),
    h(
      'div',
      { className: 'group' },
      h('strong', {}, 'Outside the points'),
      h('label', { className: 'row' }, h('span', {}, 'Fallback'), fallback),
      h('span', { className: 'status' }, 'nearest_side extends the outer triangles; none shows nothing there.'),
    ),
    h(
      'div',
      { className: 'group' },
      h('strong', {}, 'Add a picture or map'),
      h('label', { className: 'row' }, h('span', {}, 'Type'), type),
      h('label', { className: 'row' }, h('span', {}, 'Id'), id),
      h('label', { className: 'row' }, h('span', {}, 'URL'), url),
      h('label', { className: 'row' }, h('span', {}, 'or file'), file),
      h('span', { className: 'status' }, 'Use an existing image id to replace its picture. You can also drop files onto the page.'),
      h('div', { className: 'actions' }, add),
    ),
    h(
      'div',
      { className: 'group' },
      h('strong', {}, 'Import points'),
      h('label', { className: 'row' }, h('span', {}, 'Into'), gjTarget),
      h('label', { className: 'row' }, h('span', {}, 'Id property'), idProp),
      h('label', { className: 'row' }, h('span', {}, 'Name property'), nameProp),
      h('label', { className: 'row' }, h('span', {}, 'File'), gjFile),
      h('span', { className: 'status' }, 'GeoJSON points ([lon, lat] for maps) or SVG elements with ids (circle/ellipse/rect/text centres, untransformed).'),
    ),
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
  details.lastElementChild.classList.add('reset');
  details.addEventListener('toggle', () => (projectOpen = details.open));
  return details;
}

/**
 * Add GeoJSON Point features as control points in a space.
 * @param {*} fc FeatureCollection.
 * @param {string} spaceId
 * @param {string} [idProp='id']
 * @param {string} [nameProp='name']
 * @return {number} Number of points imported.
 */
function importGeojson(fc, spaceId, idProp = 'id', nameProp = 'name') {
  let n = 0;
  for (const ft of fc.features ?? []) {
    if (ft.geometry?.type !== 'Point') continue;
    const pid = String(ft.properties?.[idProp] ?? ft.id ?? nextId());
    tm.setControlPoint(pid, spaceId, ft.geometry.coordinates.slice(0, 2), ft.properties?.[nameProp]);
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Drag and drop: images, config.json, points.json, GeoJSON points

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;

/** @param {File} f @return {Promise<{kind: string, file: File, json?: *}>} */
async function classify(f) {
  if (f.type.startsWith('image/') || IMAGE_EXT.test(f.name)) return { kind: 'image', file: f };
  if (/\.(geo)?json$/i.test(f.name) || f.type.includes('json')) {
    try {
      const json = JSON.parse(await f.text());
      if (Array.isArray(json?.spaces)) return { kind: 'config', file: f, json };
      if (json?.type === 'FeatureCollection' || Array.isArray(json?.features)) return { kind: 'geojson', file: f, json };
      if (json?.points && typeof json.points === 'object') return { kind: 'points', file: f, json };
    } catch {
      /* not JSON */
    }
  }
  return { kind: 'unknown', file: f };
}

/**
 * Space id for a picture file: the matching image space (by file name or id),
 * else a new unique id from the file name.
 * @param {string} name
 * @return {{id: string, existing: *}}
 */
function imageTarget(name) {
  const byUrl = config.spaces.find((s) => s.type === 'image' && s.url?.split('/').pop() === name);
  if (byUrl) return { id: byUrl.id, existing: byUrl };
  const stem = name.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
  const same = config.spaces.find((s) => s.id === stem);
  if (!same) return { id: stem, existing: null };
  if (same.type === 'image') return { id: stem, existing: same };
  let i = 2;
  while (config.spaces.some((s) => s.id === `${stem}-${i}`)) i++;
  return { id: `${stem}-${i}`, existing: null };
}

/** @param {FileList|Array<File>} fileList */
async function dropFiles(fileList) {
  const items = await Promise.all([...fileList].map(classify));
  const of = (/** @type {string} */ k) => items.filter((it) => it.kind === k);
  const skipped = of('unknown').map((it) => it.file.name);
  let points = tm.getControlPoints();
  let snapped = false;
  let needRebuild = false;

  const cfg = of('config').at(-1);
  if (cfg && confirm(`Load ${cfg.file.name}? The spaces are replaced; the control points are kept.`)) {
    const old = config;
    config = cfg.json;
    config.points ??= 'points.json';
    // Local pictures stay only where the space still names the same file.
    for (const sid of Object.keys(localFiles)) {
      if (config.spaces.find((s) => s.id === sid)?.url !== old.spaces.find((s) => s.id === sid)?.url) delete localFiles[sid];
    }
    needRebuild = true;
  }

  for (const { file } of of('image')) {
    const { id, existing } = imageTarget(file.name);
    /** @type {*} */
    const sc = existing ?? { id, type: 'image', title: id };
    if (existing) delete existing.size; // re-read from the new picture
    if (localFiles[id]) URL.revokeObjectURL(localFiles[id]);
    localFiles[id] = URL.createObjectURL(file);
    sc.url = file.name; // copy the file next to config.json when publishing
    if (!existing) config.spaces.push(sc);
    needRebuild = true;
  }

  const pts = of('points').at(-1);
  if (pts && confirm(`Replace the control points with the ${Object.keys(pts.json.points).length} in ${pts.file.name}? (Ctrl+Z undoes this.)`)) {
    snapshot();
    snapped = true;
    points = pts.json.points;
    activeId = null;
    if (!needRebuild) tm.setControlPoints(points);
  }

  if (needRebuild) await rebuild(points);

  for (const { file, json } of of('geojson')) {
    const maps = spaces.filter((s) => s.geographic);
    let target = maps[0]?.id;
    if (!target) {
      skipped.push(`${file.name} (no map space to put GeoJSON points in)`);
      continue;
    }
    if (maps.length > 1) {
      target = prompt(`Import the points of ${file.name} into which map? (${maps.map((s) => s.id).join(', ')})`, target);
      if (!target) continue;
      if (!maps.some((s) => s.id === target)) {
        skipped.push(`${file.name} (no map space "${target}")`);
        continue;
      }
    }
    if (!snapped) snapshot();
    snapped = true;
    importGeojson(json, target);
  }

  afterChange();
  if (skipped.length) alert(`Not loaded:\n${skipped.join('\n')}\n\nDrop pictures, config.json, points.json or GeoJSON points.`);
}

const dropOverlay = h('div', { className: 'drop-overlay', hidden: true }, h('div', {}, 'Drop pictures, config.json, points.json or GeoJSON points'));
document.body.append(dropOverlay);
let dragDepth = 0;
const hasFiles = (/** @type {DragEvent} */ e) => e.dataTransfer?.types.includes('Files');
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  dropOverlay.hidden = false;
});
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) {
    dragDepth = 0;
    dropOverlay.hidden = true;
  }
});
document.addEventListener('drop', (e) => {
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  if (!tm) return;
  dropFiles(e.dataTransfer.files).catch((err) => {
    console.error(err);
    alert(`Could not load the dropped files: ${err.message ?? err}`);
  });
});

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
  } else if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) newPoint();
});

/** Header picker: open any demo that has a config.json, or a new project. */
async function projectPicker() {
  const select = /** @type {HTMLSelectElement} */ (document.getElementById('project'));
  const demos = await (await fetch('demos/index.json')).json();
  const ids = [...new Set(demos.map((d) => d.id))];
  const have = await Promise.all(ids.map((id) => fetch(`demos/${id}/config.json`, { method: 'HEAD' }).then((r) => r.ok && /json/.test(r.headers.get('content-type') ?? '') && id, () => false)));
  for (const id of have.filter(Boolean)) select.append(h('option', { value: id }, demos.find((d) => d.id === id).title));
  select.value = demoId ?? '';
  select.addEventListener('change', () => (location.search = select.value ? `?d=${select.value}` : ''));
}
projectPicker().catch(console.warn);

start().catch((e) => {
  console.error(e);
  panels.replaceChildren(h('div', { className: 'notice' }, h('h2', {}, 'Could not start the editor'), h('p', {}, String(e.message ?? e))));
});
