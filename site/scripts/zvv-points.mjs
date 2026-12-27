// Build demos/zvv/points.json: every S-Bahn station on the ZVV network map
// ("S-Bahnen, Busse und Schiffe"), linked to its position in OpenStreetMap.
//
// Inputs
// - The ZVV network map PDF (© Zürcher Verkehrsverbund, "Gültig ab
//   13.12.2026 / V01"), from
//   https://www.zvv.ch/content/dam/fahrgastinfo/netzpläne/zvv-verbund.pdf
//   (linked as "ZVV Verbund und hindernisfreies Reisen" on
//   https://www.zvv.ch/de/fahrplan-und-informationen/liniennetzplaene.html).
//   One A3 page, 841.89 × 1190.55 pt.
// - stations.geojson: OSM stations (© OpenStreetMap contributors, ODbL), made
//   from an Overpass API result with --stations (query below).
//
// The web image is the PDF rendered at 216 dpi, i.e. exactly 3 pixels per PDF
// point (2526 × 3572 px):
//   pdftoppm -r 216 -singlefile -jpeg -jpegopt quality=80,progressive=y zvv-verbund.pdf public/demos/zvv/zvv
// Image position = [3 · x_pt, 3 · (1190.55 − y_pt)] (top-left origin, y down).
//
// How the PDF is read
// The page content stream is interpreted here (no PDF library needed): paths
// with their fill colours, and text glyphs with their positions.
// - Station symbols: a white shape (circle, or rounded bar across several
//   lines) painted directly before a slightly larger black ring of the same
//   shape. Stations where not every train stops have a red instead of a white
//   circle. The symbol's centre is the centre of the white shape's bounding
//   box. Black squares with pictograms (accessibility) are left out.
// - Station names: black text in the 6.46 pt station font (regular, or bold
//   for Zürich HB and Zürich Flughafen). Glyphs that follow each other form a
//   line. A following line just below with the same angle continues the name
//   if the break makes sense ("Thalheim-" / "Altikon", "Uetikon" / "am See",
//   "Zürich" / "Seebach" is an OSM station), but not if the second line touches
//   a symbol of its own (the rotated list "Bremgarten", "Obertor", ... on the
//   Bremgarten-Dietikon line). Rotated names work the same way.
// - Each name gets the nearest free symbol (closest pairs first). About 40
//   symbols are left over: second symbols of a station on a parallel line
//   (Herblingen, Kemptthal, Wallisellen, the parts *2–*4 of Zürich HB). They are
//   not used; the point is the symbol nearest the name.
// - Left out: the legend boxes at the bottom left and centre (EXCLUDE), and
//   names without a symbol ("Muri AG", where the S42 leaves the map).
//
// Matching with OSM: by normalised name, preferring railway stations and halts
// over tram stops (the Forchbahn runs as a tram in the city). Where the map
// shortens the name, "Zürich <name>" ("Selnau"), the name without canton code
// ("Wetzikon" for "Wetzikon ZH") or an OSM name that starts or ends with the
// name ("Obertor" for "Bremgarten Obertor") is used; ALIAS has the rest. Names
// with several OSM candidates: a first pass with the unique ones builds a TIN,
// which predicts where the station is, and the nearest candidate is chosen.
// The script warns about stations far from where their neighbours put them.
// ZVV_DEBUG=<file.json> writes the symbols and names for checking.
//
// Overpass query (overpass-turbo.eu), save the result as JSON:
//   [out:json][timeout:180];
//   ( nwr["railway"~"^(station|halt|tram_stop)$"]["name"](46.85,8.05,47.85,9.40);
//     nwr["public_transport"="station"]["name"](46.85,8.05,47.85,9.40); );
//   out center tags;
//
// Usage (from site/; the PDF is not in the repository, download it first):
//   node scripts/zvv-points.mjs --stations <overpass.json> <stations.geojson>
//   node scripts/zvv-points.mjs <zvv-verbund.pdf> <stations.geojson> <points.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { buildTin } from '../../packages/tinshift/src/build.js';
import { TinShift } from '../../packages/tinshift/src/index.js';

if (process.argv[2] === '--stations') {
  // Overpass JSON -> compact GeoJSON (name, kind, lon/lat).
  const [, , , input, output] = process.argv;
  const kind = (t) =>
    t.railway === 'station' || t.railway === 'halt'
      ? 'rail'
      : t.railway === 'tram_stop'
        ? 'tram'
        : t.train === 'yes' || t.light_rail === 'yes'
          ? 'rail'
          : 'other';
  const seen = new Set();
  const features = JSON.parse(readFileSync(input, 'utf8'))
    .elements.filter((e) => e.tags?.name)
    // Bus stations and the like.
    .filter((e) => !(e.tags.public_transport === 'station' && !e.tags.railway && !e.tags.train && !e.tags.light_rail && !e.tags.tram))
    .map((e) => ({
      type: 'Feature',
      properties: { name: e.tags.name, kind: kind(e.tags), osm: `${e.type}/${e.id}`, ...(e.tags.uic_ref ? { uic: e.tags.uic_ref } : {}) },
      geometry: { type: 'Point', coordinates: [+(e.lon ?? e.center.lon).toFixed(6), +(e.lat ?? e.center.lat).toFixed(6)] },
    }))
    // Tram stop positions come in pairs (one per direction): keep one per name and kind.
    .filter((f) => {
      if (f.properties.kind !== 'tram') return true;
      const key = f.properties.name;
      return !seen.has(key) && seen.add(key);
    });
  writeFileSync(output, JSON.stringify({ type: 'FeatureCollection', features }).replace(/\},\{"type"/g, '},\n{"type"'));
  console.log(`${features.length} stations`);
  process.exit(0);
}

const [pdfPath, geojsonPath, outPath] = process.argv.slice(2);

const SCALE = 3; // image pixels per PDF point (216 dpi)
const PAGE_H = 1190.55;
const toImage = ([x, y]) => [x * SCALE, (PAGE_H - y) * SCALE];

// Legend boxes, in image pixels [x0, y0, x1, y1]: a list, not positions.
const EXCLUDE = [
  [0, 2940, 480, 3572], // line colours, symbols, Zürich HB platforms, overview map
  [480, 3100, 1030, 3572], // accessibility legend
];
// Names on the map that differ from OSM.
const ALIAS = {
  'Jestetten (D)': 'Jestetten',
  'Lottstetten (D)': 'Lottstetten',
  'Schloss Laufen': 'Schloss Laufen am Rheinfall',
  'Uetikon am See': 'Uetikon',
  'Winkel am Zürichsee': 'Winkel',
  'Urdorf Weihermatt': 'Weihermatt',
  'Zürich HB': 'Zürich Hauptbahnhof',
};
// Two-line names that the rules below cannot recognise.
const TWO_LINES = new Set(['Urdorf Weihermatt']);

// ---------------------------------------------------------------- PDF reading

function loadPdf(path) {
  const buf = readFileSync(path);
  const bin = buf.toString('latin1');
  const obj = (n) => {
    const m = new RegExp(`(?:^|\\s)${n} 0 obj`).exec(bin);
    if (!m) throw new Error('PDF object not found: ' + n);
    const start = m.index + m[0].length;
    return { start, text: bin.slice(start, bin.indexOf('endobj', start)) };
  };
  const stream = (n) => {
    const { start, text } = obj(n);
    const len = +/\/Length (\d+)/.exec(text)[1];
    const s = bin.indexOf('stream', start) + 6;
    const off = s + (bin[s] === '\r' ? 2 : 1);
    const data = buf.subarray(off, off + len);
    return /FlateDecode/.test(text.slice(0, text.indexOf('stream'))) ? inflateSync(data) : data;
  };
  return { bin, obj, stream };
}

const GLYPHS = {
  space: ' ', hyphen: '-', period: '.', comma: ',', colon: ':', slash: '/', parenleft: '(',
  parenright: ')', endash: '–', asterisk: '*', plus: '+', quoteright: '’', ampersand: '&',
  adieresis: 'ä', odieresis: 'ö', udieresis: 'ü', Adieresis: 'Ä', Odieresis: 'Ö', Udieresis: 'Ü',
  eacute: 'é', egrave: 'è', agrave: 'à', ecircumflex: 'ê', ccedilla: 'ç', copyright: '©',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};
const glyphChar = (name) => {
  const base = name.replace(/\.\w+$/, ''); // one.tf, hyphen.case
  return GLYPHS[base] ?? (base.length === 1 ? base : '?');
};

function readFonts(pdf, pageText) {
  const fonts = {};
  const dict = /\/Font<<(.*?)>>/s.exec(pageText)[1];
  for (const [, name, ref] of dict.matchAll(/\/(\S+?) (\d+) 0 R/g)) {
    const t = pdf.obj(+ref).text;
    const map = {};
    for (let c = 32; c < 127; c++) map[c] = String.fromCharCode(c);
    const enc = /\/Encoding (\d+) 0 R/.exec(t);
    const diff = enc && /\/Differences\[([^\]]*)\]/.exec(pdf.obj(+enc[1]).text);
    if (diff) {
      let code = 0;
      for (const tok of diff[1].match(/\d+|\/[^\s/[\]]+/g)) {
        if (/^\d+$/.test(tok)) code = +tok;
        else map[code++] = glyphChar(tok.slice(1));
      }
    }
    fonts[name] = {
      map,
      first: +(/\/FirstChar (\d+)/.exec(t)?.[1] ?? 0),
      widths: (/\/Widths\[([^\]]*)\]/.exec(t)?.[1] ?? '').trim().split(/\s+/).map(Number),
      bold: /Bold/.test(/\/BaseFont\/(\S+?)[/>]/.exec(t)?.[1] ?? ''),
    };
  }
  return fonts;
}

function* tokens(s) {
  const isWs = (c) => ' \n\r\t\f\0'.includes(c);
  const isDelim = (c) => '()<>[]{}/%'.includes(c);
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (isWs(c)) i++;
    else if (c === '%') while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++;
    else if (c === '(') {
      const out = [];
      let depth = 1;
      for (i++; i < s.length; i++) {
        const d = s[i];
        if (d === '\\') {
          const e = s[++i];
          if (/[0-7]/.test(e)) {
            let o = e;
            while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i];
            out.push(parseInt(o, 8));
          } else if (e === '\r' || e === '\n') {
            if (e === '\r' && s[i + 1] === '\n') i++;
          } else out.push({ n: 10, r: 13, t: 9, b: 8, f: 12 }[e] ?? e.charCodeAt(0));
          continue;
        }
        if (d === '(') depth++;
        if (d === ')' && !--depth) break;
        out.push(d.charCodeAt(0));
      }
      i++;
      yield { str: out };
    } else if (c === '<' && s[i + 1] === '<') (yield { op: '<<' }), (i += 2);
    else if (c === '>' && s[i + 1] === '>') (yield { op: '>>' }), (i += 2);
    else if (c === '<') {
      const j = s.indexOf('>', i);
      const hex = s.slice(i + 1, j).replace(/\s/g, '');
      yield { str: hex.match(/.{1,2}/g)?.map((h) => parseInt(h.padEnd(2, '0'), 16)) ?? [] };
      i = j + 1;
    } else if (c === '[' || c === ']') (yield { op: c }), i++;
    else {
      let j = i + 1;
      while (j < s.length && !isWs(s[j]) && !isDelim(s[j])) j++;
      const w = s.slice(i, j);
      i = j;
      if (c === '/') yield { name: w.slice(1) };
      else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) yield { num: +w };
      else yield { op: w };
    }
  }
}

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Painted paths and text glyphs of page 1, in PDF points (y up). */
function interpret(file) {
  const pdf = loadPdf(file);
  const page = pdf.obj(+/\/Kids\[(\d+) 0 R/.exec(pdf.bin)[1]).text;
  const contents = /\/Contents\[([^\]]*)\]/.exec(page)?.[1].match(/\d+(?= 0 R)/g) ?? [/\/Contents (\d+) 0 R/.exec(page)[1]];
  const fonts = readFonts(pdf, page);
  const src = contents.map((n) => pdf.stream(+n).toString('latin1')).join('\n');

  const paths = [];
  const glyphs = [];
  let gs = { ctm: [1, 0, 0, 1, 0, 0], fill: [0], fcs: 'DeviceGray' };
  const stack = [];
  let ops = [];
  let path = [];
  let cur = null;
  let ts = { font: null, size: 1, tc: 0, tw: 0, h: 1, tl: 0, rise: 0 };
  let tm = null;
  let tlm = null;
  let arr = null;
  let arrDepth = 0;
  let dictDepth = 0;
  const pt = (x, y) => apply(gs.ctm, x, y);
  const show = (bytes) => {
    const f = fonts[ts.font];
    for (const c of bytes) {
      const w = (f.widths[c - f.first] ?? 0) / 1000;
      const trm = mul([ts.size * ts.h, 0, 0, ts.size, 0, ts.rise], mul(tm, gs.ctm));
      const [x, y] = apply(trm, 0, 0);
      const [ex, ey] = apply(trm, w, 0);
      const [hx, hy] = apply(trm, 0, 0.7); // cap height
      glyphs.push({ ch: f.map[c] ?? '?', x, y, ex, ey, ux: hx - x, uy: hy - y, fill: gs.fill, bold: f.bold });
      tm = mul([1, 0, 0, 1, (w * ts.size + ts.tc + (c === 32 ? ts.tw : 0)) * ts.h, 0], tm);
    }
  };
  for (const t of tokens(src)) {
    if (t.op === '[') {
      if (!arrDepth++) arr = [];
      continue;
    }
    if (t.op === ']') {
      if (!--arrDepth) ops.push({ arr });
      continue;
    }
    if (arrDepth) {
      arr.push(t);
      continue;
    }
    if (t.op === '<<' || t.op === '>>') {
      dictDepth += t.op === '<<' ? 1 : -1;
      continue;
    }
    if (dictDepth) continue;
    if (!t.op) {
      ops.push(t);
      continue;
    }
    const a = ops.map((o) => o.num);
    switch (t.op) {
      case 'q': stack.push(gs); gs = { ...gs }; break;
      case 'Q': gs = stack.pop(); break;
      case 'cm': gs.ctm = mul(a, gs.ctm); break;
      case 'cs': gs.fcs = ops[0].name; break;
      case 'g': case 'rg': case 'k': gs.fill = a; gs.fcs = { g: 'DeviceGray', rg: 'DeviceRGB', k: 'DeviceCMYK' }[t.op]; break;
      case 'sc': case 'scn': gs.fill = a.filter((v) => v !== undefined); break;
      case 'm': path.push([(cur = pt(a[0], a[1]))]); break;
      case 'l': path.at(-1).push((cur = pt(a[0], a[1]))); break;
      case 'c': path.at(-1).push(pt(a[0], a[1]), pt(a[2], a[3]), (cur = pt(a[4], a[5]))); break;
      case 'v': path.at(-1).push(cur, pt(a[0], a[1]), (cur = pt(a[2], a[3]))); break;
      case 'y': path.at(-1).push(pt(a[0], a[1]), (cur = pt(a[2], a[3])), cur); break;
      case 're': {
        const [x, y, w, h] = a;
        path.push([pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)]);
        break;
      }
      case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'S': case 's': {
        if (path.length) {
          const all = path.flat();
          const xs = all.map((p) => p[0]);
          const ys = all.map((p) => p[1]);
          paths.push({
            fill: /^[fFBb]/.test(t.op) ? `${gs.fcs}[${gs.fill}]` : null,
            n: path.map((s) => s.length).join(','),
            box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          });
        }
        path = [];
        break;
      }
      case 'n': path = []; break;
      case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
      case 'Tf': ts.font = ops[0].name; ts.size = a[1]; break;
      case 'Tc': ts.tc = a[0]; break;
      case 'Tw': ts.tw = a[0]; break;
      case 'Tz': ts.h = a[0] / 100; break;
      case 'TL': ts.tl = a[0]; break;
      case 'Ts': ts.rise = a[0]; break;
      case 'Tm': tm = tlm = a; break;
      case 'Td': tm = tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); break;
      case 'TD': ts.tl = -a[1]; tm = tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); break;
      case 'T*': tm = tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); break;
      case "'": tm = tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); show(ops[0].str); break;
      case 'Tj': show(ops[0].str); break;
      case 'TJ':
        for (const e of ops[0].arr) {
          if (e.str) show(e.str);
          else if (e.num !== undefined) tm = mul([1, 0, 0, 1, (-e.num / 1000) * ts.size * ts.h, 0], tm);
        }
        break;
      default:
        break;
    }
    ops = [];
  }
  return { paths, glyphs };
}

// ------------------------------------------------------- symbols and names

const { paths, glyphs } = interpret(pdfPath);
const BLACK = 'CS1[1]'; // the black separation colour of rings and names
const WHITE = 'DeviceCMYK[0,0,0,0]';
const RED = 'DeviceCMYK[0,1,1,0]';
const inside = (b, c, tol = 0.01) => c[0] >= b[0] - tol && c[1] >= b[1] - tol && c[2] <= b[2] + tol && c[3] <= b[3] + tol;
const excluded = ([x, y]) => EXCLUDE.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);

const symbols = [];
for (let i = 1; i < paths.length; i++) {
  const ring = paths[i];
  const inner = paths[i - 1];
  const b = ring.box;
  if (ring.fill !== BLACK || (inner.fill !== WHITE && inner.fill !== RED)) continue;
  if (b[2] - b[0] > 60 || b[3] - b[1] > 60 || !inside(b, inner.box)) continue; // Zürich HB's longest bar is 40 pt
  if (/,/.test(inner.n) || +inner.n <= 4) continue; // circles and bars; pictogram squares are plain rectangles
  const c = inner.box;
  const pos = toImage([(c[0] + c[2]) / 2, (c[1] + c[3]) / 2]);
  if (excluded(pos)) continue;
  symbols.push({ pos, box: [c[0] * SCALE, (PAGE_H - c[3]) * SCALE, c[2] * SCALE, (PAGE_H - c[1]) * SCALE], red: inner.fill === RED });
}

// OSM stations, by normalised name and by name without a canton code
// ("Wetzikon ZH", "Rapperswil SG", "Waldshut (D)" -> wetzikon, rapperswil, waldshut).
const norm = (s) =>
  s
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bst\b\.?/g, 'sankt')
    .replace(/[^a-z0-9]+/g, '');
const base = (s) => norm(s.replace(/\s*\((D|[A-Z]{2})\)$|\s+([A-Z]{2}|SBB|SOB)$/, ''));
const stations = JSON.parse(readFileSync(geojsonPath, 'utf8')).features.map((f) => ({ ...f.properties, lonLat: f.geometry.coordinates }));
const index = (key) => {
  const m = new Map();
  for (const s of stations) {
    const k = key(s.name);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(s);
  }
  return m;
};
const byName = index(norm);
const byBase = index(base);
const RANK = { rail: 0, other: 1, tram: 2 };
/** OSM stations a name on the map can stand for, best kind only. */
const candidates = (name) => {
  name = ALIAS[name] ?? name;
  // The exact name, and in the city "Zürich <name>" ("Selnau"; "Leimbach" is
  // also a station in Aargau). Otherwise the name without canton code.
  let c = [...(byName.get(norm(name)) ?? []), ...(byName.get(norm('Zürich ' + name)) ?? [])];
  if (!c.length) c = byBase.get(base(name)) ?? [];
  // Otherwise the map shows only part of the OSM name ("Obertor" for "Bremgarten Obertor",
  // "Goldbach" for "Küsnacht Goldbach", "Neuhaus" for "Neuhaus bei Hinteregg").
  if (!c.length) c = stations.filter((s) => s.name.endsWith(' ' + name) || s.name.startsWith(name + ' '));
  const best = Math.min(...c.map((s) => RANK[s.kind]));
  return c.filter((s) => RANK[s.kind] === best); // a station beats a tram stop of the same name
};

// Station names: lines of glyphs, then lines joined into names.
const CAP = 4.52; // cap height of the station font (6.46 pt)
const isBlack = (f) => (f.length === 1 && f[0] === 1) || f.join() === '0,0,0,1';
const nameGlyphs = glyphs.filter((g) => isBlack(g.fill) && Math.abs(Math.hypot(g.ux, g.uy) - CAP) < 0.05);
const lines = [];
for (const g of nameGlyphs) {
  const line = lines.at(-1);
  const last = line?.g.at(-1);
  if (last && Math.hypot(g.x - last.ex, g.y - last.ey) < CAP * 0.7 && Math.abs(Math.atan2(g.ey - g.y, g.ex - g.x) - line.angle) < 0.01) {
    line.g.push(g);
    continue;
  }
  lines.push({ g: [g], angle: Math.atan2(g.ey - g.y, g.ex - g.x) });
}
const glyphBox = (g) => {
  const pts = [[g.x, g.y], [g.ex, g.ey], [g.ex + g.ux, g.ey + g.uy], [g.x + g.ux, g.y + g.uy]].map(toImage);
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
};
const boxDist = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
// Distance from either end of a line of text to the nearest symbol, in pixels.
const symbolDist = (line) => {
  const ends = [line.g.find((g) => g.ch !== ' '), line.g.findLast((g) => g.ch !== ' ')].map(glyphBox);
  return Math.min(...symbols.flatMap((s) => ends.map((b) => boxDist(b, s.box))));
};
// "Thalheim-" + "Altikon" -> "Thalheim-Altikon", "Stoffel-" + "bach" -> "Stoffelbach",
// "Nieder-und" + "Oberurnen" -> "Nieder- und Oberurnen", "Zürich" + "Seebach" -> "Zürich Seebach".
const join = (a, b) =>
  /-und$/.test(a) ? a.replace(/-und$/, '- und ') + b : /-$/.test(a) ? (/^[a-zäöü]/.test(b) ? a.slice(0, -1) + b : a + b) : a + ' ' + b;
const names = [];
for (const line of lines) {
  line.text = line.g.map((g) => g.ch).join('').replace(/\s+/g, ' ').trim();
  if (!line.text || /^S\d+$/.test(line.text)) continue; // line numbers
  const prev = names.at(-1);
  if (prev) {
    // The next line of the same name starts one line lower (5–13 pt, across the
    // text) and overlaps it along the text. Lists of separate stations
    // look the same, so the joined name must make sense: a hyphen, lower case
    // letter or "am" at the break, or the joined name is an OSM station and
    // the second line does not touch a symbol of its own.
    const pl = prev.lines.at(-1);
    const p = pl.g[0];
    const q = line.g[0];
    const [dx, dy] = [q.x - p.x, q.y - p.y];
    const along = dx * Math.cos(line.angle) + dy * Math.sin(line.angle);
    const across = -dx * Math.sin(line.angle) + dy * Math.cos(line.angle);
    const len = (l) => Math.hypot(l.g.at(-1).ex - l.g[0].x, l.g.at(-1).ey - l.g[0].y);
    const joined = join(prev.name, line.text);
    const sensible =
      /-(und)?$/.test(prev.name) ||
      /^[a-zäöü]/.test(line.text) ||
      / (am|an der|bei)$/.test(prev.name) ||
      TWO_LINES.has(joined) ||
      // "Bremgarten" / "Obertor" are two stations in a list: the second line touches its own symbol.
      (candidates(joined).length && symbolDist(line) > 1);
    if (Math.abs(line.angle - prev.angle) < 0.01 && across < -5 && across > -13 && along < len(pl) && along + len(line) > 0 && sensible) {
      prev.lines.push(line);
      prev.name = joined;
      continue;
    }
  }
  names.push({ angle: line.angle, lines: [line], name: line.text });
}
for (const n of names) {
  n.glyphs = n.lines.flatMap((l) => l.g).filter((g) => g.ch !== ' ');
  // Glyph boxes in image pixels.
  n.boxes = n.glyphs.map(glyphBox);
  n.pos = toImage([n.glyphs[0].x, n.glyphs[0].y]);
}
const labels = names.filter((n) => !excluded(n.pos));

// Pair names and symbols, closest first (distance between boxes, in pixels).
// Symbols left over are a second symbol of a station on a parallel line
// (Herblingen, Kemptthal, the four parts of Zürich HB); they are not used.
const pairs = [];
labels.forEach((l, li) =>
  symbols.forEach((s, si) => {
    const d = Math.min(...l.boxes.map((b) => boxDist(b, s.box)));
    if (d < 40) pairs.push({ li, si, d });
  }),
);
pairs.sort((a, b) => a.d - b.d);
const symOf = new Map();
const used = new Set();
for (const { li, si, d } of pairs) {
  if (symOf.has(li) || used.has(si)) continue;
  symOf.set(li, { si, d });
  used.add(si);
}
const marks = [];
labels.forEach((l, li) => {
  if (!symOf.has(li)) {
    console.warn('name without symbol:', l.name, l.pos.map(Math.round).join(','));
    return;
  }
  const { si, d } = symOf.get(li);
  marks.push({ name: l.name, zvv: symbols[si].pos, d, label: l.pos });
});
if (process.env.ZVV_DEBUG) writeFileSync(process.env.ZVV_DEBUG, JSON.stringify({ marks, symbols: symbols.map((s, i) => ({ ...s, used: used.has(i) })) }));
console.log(`${symbols.length - used.size} symbols without a name of their own (second symbols of stations)`);

// ------------------------------------------------------------ OSM matching

for (const m of marks) {
  m.cands = candidates(m.name);
  if (!m.cands.length) console.warn('no OSM station for', m.name);
}
// A station that is the only candidate of one name is not a candidate for
// others ("Freienbach SOB" is labelled, so "Freienbach" is Freienbach SBB).
const taken = new Set(marks.filter((m) => m.cands.length === 1).map((m) => m.cands[0]));
for (const m of marks) if (m.cands.length > 1) m.cands = m.cands.filter((s) => !taken.has(s));

const merc = ([lon, lat]) => [(lon * Math.PI * 6378137) / 180, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 6378137];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tinOf = (pts, fallbackStrategy) =>
  TinShift.fromJSON(buildTin(pts.map((p) => ({ source: [p.zvv[0], -p.zvv[1]], target: merc(p.station.lonLat) })), { fallbackStrategy }));
// Pass 1: names with one candidate. Pass 2: the candidate nearest to the predicted position.
let predict = null;
let points = [];
for (const pass of [1, 2]) {
  points = [];
  for (const m of marks) {
    let s = m.cands.length === 1 ? m.cands[0] : null;
    if (!s && predict && m.cands.length) {
      const p = predict.forward([m.zvv[0], -m.zvv[1]]);
      s = m.cands.reduce((a, b) => (dist(merc(b.lonLat), p) < dist(merc(a.lonLat), p) ? b : a));
    }
    if (s) points.push({ ...m, station: s });
  }
  predict = tinOf(points, 'nearest_side');
  if (pass === 2 && process.env.ZVV_DEBUG) for (const p of points) if (norm(p.name) !== norm(p.station.name)) console.log(`${p.name} -> ${p.station.name} (${p.cands.length})`);
}
// Report stations far from where their neighbours put them (likely wrong matches).
for (const p of points) {
  const q = tinOf(points.filter((o) => o !== p), 'none').forward([p.zvv[0], -p.zvv[1]]);
  if (q && dist(q, merc(p.station.lonLat)) > 5000) console.warn(`check ${p.name}: ${(dist(q, merc(p.station.lonLat)) / 1000).toFixed(1)} km from where its neighbours put it`);
}

const dup = points.filter((p, i) => points.findIndex((q) => q.station === p.station) !== i);
for (const p of dup) console.warn('OSM station used twice:', p.station.name);
const slug = (s) => norm(s.replace(/\bSt\./g, 'Sankt'));
points.sort((a, b) => a.name.localeCompare(b.name, 'de'));
const out = {};
for (const p of points) {
  let id = slug(p.name);
  while (out[id]) id += '_';
  out[id] = { name: p.name, zvv: p.zvv.map((v) => +v.toFixed(1)), swissimage: p.station.lonLat.map((v) => +v.toFixed(6)) };
}
writeFileSync(outPath, JSON.stringify({ points: out }).replace(/\},"/g, '},\n"') + '\n');
console.log(`${points.length} points (${symbols.length} station symbols, ${labels.length} names)`);
