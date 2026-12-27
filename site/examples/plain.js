import { Tinmap } from '@robinini/tinmap';
import { DomSpace } from '@robinini/tinmap/dom';

const { points } = await (await fetch('../demos/london/points.json')).json();

// Draw the stations into the SVG at their real positions (Web Mercator
// metres, y down), each <circle> with the station id.
const R = 6378137;
const merc = ([lon, lat]) => [(R * lon * Math.PI) / 180, -R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
const svg = document.getElementById('geo');
const xy = Object.entries(points).map(([id, p]) => [id, merc(p.osm)]);
const xs = xy.map(([, c]) => c[0]);
const ys = xy.map(([, c]) => c[1]);
const pad = 2000;
const [minx, miny] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
svg.setAttribute('viewBox', `${minx} ${miny} ${Math.max(...xs) - minx + pad} ${Math.max(...ys) - miny + pad}`);
for (const [id, [x, y]] of xy) {
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [k, v] of Object.entries({ id: `s${id}`, cx: x, cy: y, r: 250 })) c.setAttribute(k, v);
  svg.append(c);
}

// <img>: natural pixels; for an SVG image give its viewBox size.
const img = document.getElementById('tube');
await img.decode();
const tube = new DomSpace({ id: 'tube', element: img, size: [2500, 1320] });
// Inline <svg>: user units (viewBox).
const geo = new DomSpace({ id: 'geo', element: svg });

// Tube positions from the file; geo positions from the SVG elements by id.
const fromIds = geo.pointsFromIds('circle[id]');
const controlPoints = {};
for (const [id, p] of Object.entries(points)) {
  if (fromIds[`s${id}`]) controlPoints[id] = { name: p.name, tube: p.tube, geo: fromIds[`s${id}`] };
}

window.tinmap = new Tinmap({ spaces: [tube, geo], controlPoints });
