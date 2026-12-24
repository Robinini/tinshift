import './style.css';
import { Tinmap } from 'tinmap';
import { DomSpace } from 'tinmap/dom';
import { loadDemo, resolveUrl } from './lib.js';

const { config, points, base } = await loadDemo('london');
const tubeConf = config.spaces.find((s) => s.id === 'tube');

// <img>: coordinates are natural image pixels. The SVG's viewBox is
// 1190.6 x 878.7, the same units the control points use.
const img = /** @type {HTMLImageElement} */ (document.getElementById('tube'));
img.src = resolveUrl(tubeConf.url, base);
await img.decode();

// Inline SVG: station dots in Web Mercator metres (y down), viewBox fitted
// to the stations. Its control points come from the dot positions.
const R = 6378137;
const merc = ([lon, lat]) => [(R * lon * Math.PI) / 180, -R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
const geo = document.getElementById('geo');
const xy = Object.fromEntries(Object.entries(points).map(([id, p]) => [id, merc(p.osm)]));
const xs = Object.values(xy).map((c) => c[0]);
const ys = Object.values(xy).map((c) => c[1]);
const pad = 2000;
const [minx, miny] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
geo.setAttribute('viewBox', `${minx} ${miny} ${Math.max(...xs) - minx + pad} ${Math.max(...ys) - miny + pad}`);
for (const [id, [x, y]] of Object.entries(xy)) {
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  Object.entries({ id: `s${id}`, cx: x, cy: y, r: 250 }).forEach(([k, v]) => c.setAttribute(k, v));
  geo.append(c);
}

const tube = new DomSpace({ id: 'tube', element: img, size: tubeConf.size });
const real = new DomSpace({ id: 'geo', element: geo });

// Control points: tube positions from the file, geo positions read from the
// SVG elements by id (pointsFromIds), as you would for a hand-drawn SVG.
const fromIds = real.pointsFromIds('circle[id]');
const controlPoints = {};
for (const [id, p] of Object.entries(points)) {
  if (fromIds[`s${id}`]) controlPoints[id] = { name: p.name, tube: p.tube, geo: fromIds[`s${id}`] };
}
window.tinmap = new Tinmap({ spaces: [tube, real], controlPoints });

document.getElementById('code').textContent = `import { Tinmap } from 'tinmap';
import { DomSpace } from 'tinmap/dom';

const tube = new DomSpace({ id: 'tube', element: document.querySelector('img#tube'), size: [1190.6, 878.7] });
const real = new DomSpace({ id: 'geo', element: document.querySelector('svg#geo') });
new Tinmap({ spaces: [tube, real], controlPoints });
// controlPoints = { "<id>": { name, tube: [x, y], geo: [x, y] }, ... }`;
