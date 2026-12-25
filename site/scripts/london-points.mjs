// Build demos/london/points.json: every station on the Tube map SVG, linked
// to its position in OpenStreetMap.
//
// Inputs
// - The Wikimedia Commons Tube map "London Underground Overground DLR
//   Crossrail map.svg" (Sameboat, CC BY-SA 4.0). Station marks are <use>
//   elements whose id is the station name ("Oxford_Circus", "Canary_Wharf_dlr").
//   Tramlink stops have no id; their name is the <title> in the same <g>.
// - stations.geojson: OSM stations (© OpenStreetMap contributors, ODbL), made
//   from an Overpass API result with --stations (query below).
//
// Matching
// 1. Each mark's anchor (its point on the line) is read in a browser, so all
//    transforms apply, in viewBox units from the top-left (tinmap image coords).
// 2. The mark's name is its id, shortened token by token until an OSM
//    station has that name (or via ALIAS).
// 3. Several OSM stations can share a name (Canary Wharf: DLR, Jubilee,
//    Elizabeth). A first pass uses only unambiguous names. Its TIN predicts
//    where each mark is in reality, and the nearest candidate of a matching
//    type (DLR marks -> light rail, tram marks -> tram stops) is chosen.
// 4. Marks that resolve to the same OSM station become one point
//    (interchange circles take precedence over line ticks).
//
// Overpass query (overpass-turbo.eu), save the result as JSON:
//   [out:json][timeout:120];
//   ( nwr["railway"~"^(station|halt|tram_stop)$"]["name"](51.25,-1.0,51.80,0.40);
//     nwr["public_transport"="station"]["name"](51.25,-1.0,51.80,0.40); );
//   out center tags;
//
// Usage:
//   node scripts/london-points.mjs --stations <overpass.json> <stations.geojson>
//   node scripts/london-points.mjs <tube.svg> <stations.geojson> <points.json>
// Needs Playwright's Chromium (or PLAYWRIGHT_CHROMIUM_PATH).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildTin } from '../../packages/tinshift/src/build.js';
import { TinShift } from '../../packages/tinshift/src/index.js';

if (process.argv[2] === '--stations') {
  // Overpass JSON -> compact GeoJSON (name, kind, lon/lat).
  const [, , , input, output] = process.argv;
  const kind = (t) =>
    t.railway === 'tram_stop' ? 'tram' : /light_rail/.test(t.station ?? '') ? 'dlr' : /subway/.test(t.station ?? '') ? 'subway' : t.railway ? 'rail' : 'other';
  const features = JSON.parse(readFileSync(input, 'utf8'))
    .elements.filter((e) => e.tags?.name && !/bus station|pier/i.test(e.tags.name))
    .map((e) => ({
      type: 'Feature',
      properties: { name: e.tags.name, kind: kind(e.tags), osm: `${e.type}/${e.id}` },
      geometry: { type: 'Point', coordinates: [+(e.lon ?? e.center.lon).toFixed(6), +(e.lat ?? e.center.lat).toFixed(6)] },
    }));
  writeFileSync(output, JSON.stringify({ type: 'FeatureCollection', features }).replace(/\},\{"type"/g, '},\n{"type"'));
  console.log(`${features.length} stations`);
  process.exit(0);
}

const [svgPath, geojsonPath, outPath] = process.argv.slice(2);

// SVG ids whose station name differs from OSM.
const ALIAS = {
  Heathrow_23: 'Heathrow Terminals 2 & 3',
  Heathrow_4_piccadilly: 'Heathrow Terminal 4',
  Heathrow_4_elizabeth: 'Heathrow Terminal 4',
  Heathrow_5_Piccadilly: 'Heathrow Terminal 5',
  Heathrow_5_elizabeth: 'Heathrow Terminal 5',
  Custom_House_for_ExCeL: 'Custom House',
  Heathrow_Central: 'Heathrow Terminals 2 & 3',
  Hammersmith_circle: 'Hammersmith (Circle and Hammersmith & City lines)',
  Hammersmith_district: 'Hammersmith (District and Piccadilly lines)',
  Paddington_surface: 'Paddington (Circle and Hammersmith & City lines)',
};
// Listed in the "Outside fare zones" box at the left of the map: a list, not
// their geographic position, so they would distort all of west London.
const INSET = new Set(['Reading', 'Twyford', 'Maidenhead', 'Taplow', 'Burnham', 'Slough', 'Langley', 'Iver']);
// Drawn as groups, not <use> (measured from the Bank_Monument_hub and Aldgate groups).
const FIXED = [
  { name: 'Bank', tube: [1519, 684] },
  { name: 'Monument', tube: [1535, 706] },
  { name: 'Aldgate', tube: [1642, 662] },
];

const { chromium } = await import('playwright');
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
);
const page = await browser.newPage();
await page.goto('file://' + resolve(svgPath));
const anchors = await page.evaluate(() => {
  const svg = document.documentElement;
  const vb = svg.viewBox.baseVal;
  const inv = svg.getCTM().inverse();
  return [...svg.querySelectorAll('use[id]')]
    .filter((el) => !el.closest('defs'))
    .map((el) => {
      const pt = svg.createSVGPoint();
      pt.x = el.x.baseVal.value;
      pt.y = el.y.baseVal.value;
      const g = pt.matrixTransform(el.getCTM()).matrixTransform(inv);
      return { id: el.id, href: el.getAttribute('xlink:href') || el.getAttribute('href') || '', x: g.x - vb.x, y: g.y - vb.y };
    })
    .concat(
      // Tramlink stops have no ids; their names are in a sibling <title>.
      [...svg.querySelectorAll('#Tramlink_stations use')].map((el) => {
        const pt = svg.createSVGPoint();
        pt.x = el.x.baseVal.value;
        pt.y = el.y.baseVal.value;
        const g = pt.matrixTransform(el.getCTM()).matrixTransform(inv);
        const name = el.parentNode
          .querySelector('title')
          .textContent.replace(/ National Rail station$/, '')
          .replace(/ \((east|west)bound only\)$/, '');
        return { id: 'Tram_' + name.replace(/\W+/g, '_'), name, href: '#sttl', x: g.x - vb.x, y: g.y - vb.y };
      }),
    );
});
await browser.close();

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/^london /, '')
    .replace(/&/g, 'and')
    .replace(/['’.]/g, '')
    .replace(/ dlr$/, '')
    .replace(/[^a-z0-9]+/g, '');
const stations = JSON.parse(readFileSync(geojsonPath, 'utf8')).features.map((f) => ({
  name: f.properties.name,
  kind: f.properties.kind,
  lonLat: f.geometry.coordinates,
}));
const byName = new Map();
for (const s of stations) {
  const n = norm(s.name);
  if (!byName.has(n)) byName.set(n, []);
  byName.get(n).push(s);
}

// Marks: station symbols (lines ticks, terminals, interchanges), named.
const marks = [];
for (const a of anchors) {
  if (!/^#(st|term|int|cap)/.test(a.href) || /_(osi|acc|blink|stripe)$/.test(a.id) || INSET.has(a.id.replace(/_/g, ' '))) continue;
  let key = ALIAS[a.id] ? norm(ALIAS[a.id]) : null;
  if (!key && a.name && byName.has(norm(a.name))) key = norm(a.name);
  const toks = a.id.split('_');
  for (let k = toks.length; !key && k > 0; k--) {
    const n = norm(toks.slice(0, k).join(' '));
    if (byName.has(n)) key = n;
  }
  if (!key) {
    console.warn('no OSM station for', a.id);
    continue;
  }
  const want = /dlr/i.test(a.href + a.id) ? 'dlr' : /^#sttl|tram/i.test(a.href + a.id) ? 'tram' : /elizabeth|lioness|mildmay|weaver|suffragette|liberty|windrush|nr/i.test(a.href + a.id) ? 'rail' : 'subway';
  marks.push({ key, want, interchange: a.href.startsWith('#int') || a.href.startsWith('#cap'), tube: [a.x, a.y], id: a.id });
}
for (const f of FIXED) marks.push({ key: norm(f.name), want: 'subway', interchange: true, tube: f.tube, id: f.name });

const merc = ([lon, lat]) => [(lon * Math.PI * 6378137) / 180, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 6378137];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Pass 1: names with a single OSM station. Pass 2: predict, pick the nearest candidate.
let predict = null;
const choose = (m) => {
  const cands = byName.get(m.key);
  if (cands.length === 1) return cands[0];
  if (!predict) return null;
  const p = predict.forward([m.tube[0], -m.tube[1]]);
  // Metres to the prediction, plus 800 m if the station type doesn't fit the mark.
  const score = (s) => dist(merc(s.lonLat), p) + (s.kind === m.want || (m.want === 'rail' && s.kind === 'other') ? 0 : 800);
  return cands.reduce((a, b) => (score(b) < score(a) ? b : a));
};
let points;
for (const pass of [1, 2]) {
  const groups = new Map();
  for (const m of marks) {
    const s = choose(m);
    if (!s) continue;
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s).push(m);
  }
  points = [];
  for (const [s, ms] of groups) {
    const use = ms.some((m) => m.interchange) ? ms.filter((m) => m.interchange) : ms;
    const tube = [0, 1].map((i) => use.reduce((t, m) => t + m.tube[i], 0) / use.length);
    points.push({ name: s.name, osm: s.lonLat, tube, ids: ms.map((m) => m.id) });
  }
  // One station complex drawn as several nearby symbols matched to several OSM
  // stations of the same name (Liverpool Street, Euston, Heathrow, Canary
  // Wharf): one point at the averages. Separate points so close together on
  // the schematic but hundreds of metres apart in reality would bend the mesh.
  const MERGE = 50; // viewBox units
  const merged = [];
  for (const p of points) {
    const q = merged.find((q) => norm(q.name) === norm(p.name) && dist(q.tube, p.tube) < MERGE);
    if (!q) {
      merged.push({ ...p, n: 1 });
      continue;
    }
    for (const k of ['tube', 'osm']) q[k] = q[k].map((v, i) => (v * q.n + p[k][i]) / (q.n + 1));
    if (p.name.length < q.name.length) q.name = p.name; // "Euston" rather than "London Euston"
    q.n++;
  }
  // Two OSM stations at one symbol (e.g. rail + tram stop): keep the first.
  const seen = new Set();
  points = merged.filter((p) => !seen.has(p.tube.join()) && seen.add(p.tube.join()));
  predict = TinShift.fromJSON(
    buildTin(points.map((p) => ({ source: [p.tube[0], -p.tube[1]], target: merc(p.osm) })), { fallbackStrategy: 'nearest_side' }),
  );
}

points.sort((a, b) => a.name.localeCompare(b.name));
const out = {};
const used = new Set();
for (const p of points) {
  let id = norm(p.name);
  while (used.has(id)) id += '_';
  used.add(id);
  out[id] = { name: p.name, osm: p.osm.map((v) => +v.toFixed(6)), tube: p.tube.map((v) => +v.toFixed(2)) };
}
writeFileSync(outPath, JSON.stringify({ points: out }).replace(/\},"/g, '},\n"'));
console.log(`${points.length} points from ${marks.length} station marks`);
