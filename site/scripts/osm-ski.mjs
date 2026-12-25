// Convert an Overpass API result ("out geom") into the GeoJSON overlay of the
// ski demo: pistes and lifts as lines, stations/restaurants/places as points.
//
// Query (overpass-turbo.eu or the API), bbox = south,west,north,east:
//   [out:json][timeout:60];
//   ( way["piste:type"="downhill"](46.93,9.62,46.99,9.72);
//     way["aerialway"](46.93,9.62,46.99,9.72);
//     node["aerialway"="station"](46.93,9.62,46.99,9.72);
//     node["natural"="peak"]["name"](46.93,9.62,46.99,9.72);
//     node["amenity"~"restaurant|cafe|bar"]["name"](46.93,9.62,46.99,9.72);
//     node["place"~"hamlet|locality|isolated_dwelling"]["name"](46.93,9.62,46.99,9.72); );
//   out geom;
//
// Usage: node scripts/osm-ski.mjs <overpass.json> <out.geojson>
import { readFileSync, writeFileSync } from 'node:fs';

const [input, output] = process.argv.slice(2);
const { elements } = JSON.parse(readFileSync(input, 'utf8'));

const kindOf = (t) =>
  t['piste:type'] ? 'piste' : t.aerialway === 'station' ? 'station' : t.aerialway ? 'lift' : t.natural ? 'peak' : t.amenity ? 'restaurant' : 'place';
const round = (v) => +v.toFixed(6);

const features = [];
for (const e of elements) {
  const t = e.tags ?? {};
  const kind = kindOf(t);
  const label = t.name ?? (t['piste:ref'] ? `Piste ${t['piste:ref']}` : t.ref ?? undefined);
  const properties = { kind, ...(label ? { name: label } : {}) };
  if (t['piste:difficulty']) properties.difficulty = t['piste:difficulty'];
  if (t.ele) properties.ele = Number(t.ele);
  if (e.type === 'node') {
    features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [round(e.lon), round(e.lat)] } });
  } else if (e.type === 'way' && e.geometry) {
    const coords = e.geometry.map((p) => [round(p.lon), round(p.lat)]);
    features.push({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coords } });
  }
}
// Keep only points in the ski area (within 300 m of a piste or lift), so that
// village restaurants and the many hamlet names don't clutter the painting.
const lines = features.filter((f) => f.geometry.type === 'LineString').flatMap((f) => f.geometry.coordinates);
const near = ([lon, lat]) =>
  lines.some(([x, y]) => Math.hypot((x - lon) * 111320 * Math.cos((lat * Math.PI) / 180), (y - lat) * 110540) < 300);
const kept = features.filter((f) => f.geometry.type !== 'Point' || near(f.geometry.coordinates));
features.length = 0;
features.push(...kept);
writeFileSync(output, JSON.stringify({ type: 'FeatureCollection', features }));
const count = features.reduce((c, f) => ({ ...c, [f.properties.kind]: (c[f.properties.kind] ?? 0) + 1 }), {});
console.log(`${features.length} features`, count);
