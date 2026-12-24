// Build demos/london/points.json from the original tinmap example data:
// stations.geojson (lon/lat, ogc_fid) + Stations.svg (circles with id = ogc_fid,
// in the Tube map SVG's viewBox units).
// Usage: node scripts/london-points.mjs <stations.geojson> <Stations.svg> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';

const [geojsonPath, svgPath, outPath] = process.argv.slice(2);
const stations = JSON.parse(readFileSync(geojsonPath, 'utf8'));
const svg = readFileSync(svgPath, 'utf8');
const circles = new Map();
for (const m of svg.matchAll(/<circle\s+id="([^"]+)"\s+cx="([-\d.]+)"\s+cy="([-\d.]+)"/g)) {
  circles.set(m[1], [Number(m[2]), Number(m[3])]);
}
const points = {};
let missing = 0;
for (const f of stations.features) {
  const id = String(f.properties.ogc_fid);
  const tube = circles.get(id);
  if (!tube) {
    missing++;
    continue;
  }
  const [lon, lat] = f.geometry.coordinates;
  points[id] = { name: f.properties.name, osm: [+lon.toFixed(6), +lat.toFixed(6)], tube };
}
writeFileSync(outPath, JSON.stringify({ points }, null, 0).replace(/\},"/g, '},\n"'));
console.log(`${Object.keys(points).length} points, ${missing} stations without a schematic position`);
