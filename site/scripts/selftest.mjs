// Generates demos/selftest: 2 maps, 2 PNG images, 2 SVG images, linked by
// known smooth functions of a lon/lat grid. Used by the e2e tests to check
// all type combinations (map, raster, SVG) in a real browser.
// Usage: node scripts/selftest.mjs public/demos/selftest
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const out = process.argv[2] ?? 'public/demos/selftest';
mkdirSync(out, { recursive: true });

// --- minimal PNG encoder (RGB, 8 bit) ---
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 3 + 1) + 1 + x * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// --- spaces: grid of lon/lat points -> image positions by smooth functions ---
const W = 800;
const H = 600;
const fns = {
  png1: (u, v) => [60 + 680 * u + 25 * Math.sin(3 * v), 540 - 480 * v + 20 * Math.sin(2 * u)],
  png2: (u, v) => [740 - 640 * v, 60 + 480 * u + 15 * Math.cos(4 * v)], // rotated
  svg1: (u, v) => [80 + 600 * u * u + 40 * u, 520 - 440 * Math.sqrt(v * 0.9 + 0.1) + 40],
  svg2: (u, v) => [100 + 560 * u + 60 * v, 80 + 400 * v + 30 * u],
};
const points = {};
for (let i = 0; i <= 6; i++) {
  for (let j = 0; j <= 6; j++) {
    const u = i / 6;
    const v = j / 6;
    const p = { name: `G${i}${j}`, osm: [+(8.45 + 0.2 * u).toFixed(6), +(47.33 + 0.1 * v).toFixed(6)] };
    p.geo = p.osm.slice();
    for (const [k, f] of Object.entries(fns)) p[k] = f(u, v).map((x) => +x.toFixed(4));
    points[`g${i}${j}`] = p;
  }
}
writeFileSync(`${out}/points.json`, JSON.stringify({ points }));

const colors = { png1: [250, 235, 215], png2: [220, 240, 250] };
for (const id of ['png1', 'png2']) {
  writeFileSync(
    `${out}/${id}.png`,
    png(W, H, (x, y) => (x % 50 === 0 || y % 50 === 0 ? [150, 150, 150] : colors[id])),
  );
}
for (const id of ['svg1', 'svg2']) {
  const dots = Object.values(points)
    .map((p) => `<circle cx="${p[id][0]}" cy="${p[id][1]}" r="4" fill="#0019a8"/>`)
    .join('');
  writeFileSync(
    `${out}/${id}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#f4fff0"/>${dots}</svg>`,
  );
}

writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      title: 'Self test: all space types',
      description: 'Two maps (Web Mercator, lon/lat), two raster images, two SVGs. Used by the automated tests.',
      status: 'ready',
      spaces: [
        { id: 'osm', type: 'map', title: 'Map (EPSG:3857)', center: [8.55, 47.38], zoom: 11 },
        { id: 'geo', type: 'map', title: 'Map (EPSG:4326)', center: [8.55, 47.38], zoom: 10, projection: 'EPSG:4326' },
        { id: 'png1', type: 'image', title: 'PNG 1', url: 'png1.png' },
        { id: 'png2', type: 'image', title: 'PNG 2', url: 'png2.png' },
        { id: 'svg1', type: 'image', title: 'SVG 1', url: 'svg1.svg' },
        { id: 'svg2', type: 'image', title: 'SVG 2', url: 'svg2.svg' },
      ],
      points: 'points.json',
      fallbackStrategy: 'nearest_side',
      circle: { radius: 500, mode: 'exact' },
    },
    null,
    1,
  ),
);
console.log(`wrote ${out}`);
