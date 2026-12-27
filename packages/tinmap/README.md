# tinmap (`@robinini/tinmap`)

[![npm](https://img.shields.io/npm/v/@robinini/tinmap)](https://www.npmjs.com/package/@robinini/tinmap)

Link positions between maps, schematics, illustrations and photos. Point at a place in one
picture and see the same place in all the others.

Pictures are linked by **control points**: the same place marked in each picture. Each pair
of pictures gets a triangulated network (TIN) built from the points they share. The
transformation is [PROJ tinshift](https://proj.org/en/stable/operations/transformations/tinshift.html)
compatible, via the [`tinshift`](../tinshift) package.

- **Any to any**: maps, raster images and SVGs in any combination, one source to many targets.
- **Both directions**: if the mapping folds (schematics often do), each direction gets its own
  triangulation, so both stay unambiguous.
- **Scale at a point**: local x/y scale and rotation, and circles drawn as they appear in each
  picture, e.g. a "5 minutes walk" ellipse on a Tube map.
- **GPS**: the browser's Geolocation API, shown only inside the linked area, with an
  accuracy circle.
- **Overlays**: GeoJSON from one picture drawn in the others (e.g. OSM pistes on a painted piste map).
- **Raster warping** (OpenLayers): a street map or aerial image bent to fit a picture, or the
  picture bent to fit the map.
- **Several windows**: positions are shared between windows via BroadcastChannel.
- **Adapters**: OpenLayers, Leaflet, and plain DOM (`<img>`, inline `<svg>`) with no map library.

## Install

```
npm i @robinini/tinmap ol        # with OpenLayers
npm i @robinini/tinmap leaflet   # with Leaflet
npm i @robinini/tinmap           # plain DOM, no map library
```

On npm the package is called **`@robinini/tinmap`** (the name `tinmap` belongs to an unrelated
package). Import it under that name: `import { Tinmap } from '@robinini/tinmap'`,
`'@robinini/tinmap/ol'`, `'@robinini/tinmap/leaflet'`, `'@robinini/tinmap/dom'`.

It installs [`tinshift`](../tinshift) as a dependency. `ol` and `leaflet` are optional peer
dependencies: install the one you use. Versions follow [semver](https://semver.org); see the
[changelog](../../CHANGELOG.md).

The package is ES modules only. Use a bundler such as [Vite](https://vite.dev).

## A complete example (OpenLayers)

A Tube map next to OpenStreetMap. Move the pointer over either one and a marker shows the
same place in the other. This uses `tube.svg` from the London demo
(`site/public/demos/london/tube.svg`, CC BY-SA 4.0); any picture works if you change the
control points.

`index.html`:

```html
<!doctype html>
<html>
  <body>
    <div id="schematic" style="height: 45vh"></div>
    <div id="map" style="height: 45vh"></div>
    <script type="module" src="main.js"></script>
  </body>
</html>
```

`main.js`:

```js
import 'ol/ol.css';
import { Tinmap } from '@robinini/tinmap';
import { OlMapSpace, OlImageSpace } from '@robinini/tinmap/ol';

const osm = new OlMapSpace({ id: 'osm', target: 'map', center: [-0.12, 51.51], zoom: 13 });
const tube = await OlImageSpace.load({ id: 'tube', target: 'schematic', url: 'tube.svg' });

new Tinmap({
  spaces: [tube, osm],
  controlPoints: {
    // id: { name, <space id>: [x, y] in that space's data coordinates }
    bank:        { name: 'Bank',             osm: [-0.089375, 51.513105], tube: [1519, 684] },
    victoria:    { name: 'Victoria',         osm: [-0.14458, 51.494733],  tube: [1216.5, 906.5] },
    paddington:  { name: 'Paddington',       osm: [-0.176686, 51.515924], tube: [957.84, 722.59] },
    waterloo:    { name: 'Waterloo',         osm: [-0.112801, 51.502838], tube: [1374.86, 854.48] },
    kingscross:  { name: "King's Cross",     osm: [-0.123949, 51.530609], tube: [1330.5, 517.5] },
    liverpoolst: { name: 'Liverpool Street', osm: [-0.083463, 51.517845], tube: [1590.33, 619.17] },
  },
});
```

Run it with `npx vite` in that folder. Six points give a rough fit near central London;
the London demo uses several hundred.

## How to

### Link a map and an image

1. Make one **space** per picture. Each space has an `id`; control points use these ids as
   keys.
   - `OlMapSpace` / `LeafletMapSpace`: a web map (OpenStreetMap by default).
   - `OlImageSpace` / `LeafletImageSpace`: a zoomable image (photo, scan, SVG).
   - `DomSpace`: an `<img>` or inline `<svg>` on a plain page.
2. Mark the same places in each picture: the **control points**. You need at least 3 points
   shared by two spaces; more points give a better fit. Use the
   [editor](#make-control-points-with-the-editor) to make them.
3. Create a `Tinmap` with the spaces and the points. It builds a TIN for every pair of spaces
   that share at least 3 points, and from then on shows the pointer position in every space.

A point only needs to be in the spaces where it is visible. A photo that doesn't show a
statue simply leaves it out.

### Coordinate conventions

Control points and GeoJSON overlays use each space's **data coordinates**:

| Space | Data coordinates |
|---|---|
| `OlMapSpace`, `LeafletMapSpace` | `[lon, lat]` in degrees |
| `OlImageSpace`, `LeafletImageSpace` | image pixels from the top-left corner, y down (as in image editors). For SVG: viewBox units |
| `DomSpace` on `<svg>` | SVG user units (viewBox) |
| `DomSpace` on `<img>` | natural image pixels, or the units of the `size` option (needed for SVG images) |
| `DomSpace` on other elements | CSS pixels from the element's top-left corner |

Each space also has **internal coordinates**, which the TINs are built in:

| Space | Internal coordinates |
|---|---|
| `OlMapSpace` | the view projection (EPSG:3857 metres by default; set `projection` for another) |
| `LeafletMapSpace` | EPSG:3857 metres |
| `OlImageSpace`, `LeafletImageSpace` | image pixels, **y up** |
| `DomSpace` | same as data coordinates |

`transform()`, `pointAt()` and the `position` event use internal coordinates. Convert with
`space.fromData(c)` and `space.toData(c)`, or use `pointAtData()` and `pointAtLonLat()`.
TINs exported from a Tinmap (`getLink(a, b).tin`) are in internal coordinates too.

### Load control points from a file

The editor saves `points.json` as `{"points": {...}}`. Pass the inner object:

```js
const { points } = await (await fetch('points.json')).json();
const tm = new Tinmap({ spaces: [tube, osm], controlPoints: points });
```

Change points later with `tm.setControlPoints(points)`, `tm.setControlPoint(id, spaceId, [x, y])`
and `tm.removeControlPoint(id)`. `tm.getControlPoints()` returns them in the same format.

### Make control points with the editor

The editor is `site/editor.html` in this repository, also online at
https://robinini.github.io/tinshift/editor.html. To run it locally:

```
git clone https://github.com/Robinini/tinshift.git
cd tinshift
npm install
npm run dev          # then open http://localhost:5173/editor.html
```

1. Drop your pictures onto the page, or add pictures and an OpenStreetMap map in the side
   panel. Each one becomes a space.
2. Start a new point, then click where that place is in each picture. Hover to see where the
   current triangles put it, which shows where points are missing or wrong.
3. Turn on "Triangles" to see the mesh. Folded (flipped) triangles are drawn in red; they
   usually mean a misplaced point.
4. Export `points.json` (the control points), `config.json` (the spaces) or a TIN for one
   pair of spaces (PROJ TIN JSON, usable with `tinshift` and with PROJ's `+proj=tinshift`).

Your work is saved in the browser. You can drop `config.json`, `points.json` or GeoJSON points
onto the page to load them again. `editor.html?d=london` opens one of the demos for editing.
`config.json` describes a demo for the demo site; in your own code you create the spaces
yourself, as above.

### Red (folded) triangles

With "Triangles" switched on (`showMesh`), triangles drawn in **red are folded**: the same three
control points go round clockwise in one picture and anticlockwise in the other, so the triangle
is mirrored. Next to it, the triangles in the other picture overlap, and a position there lies in
more than one triangle.

**Why it happens**
- **Schematics** straighten and space out lines, so stations swap order across a line. On the ZVV
  plan, the Glarus line is drawn as a straight vertical row; on the Tube map, the Tramlink stops are
  drawn as a straight row.
- **Photos of a 3D scene from different angles** reorder things in depth. A point on a roof can
  pass in front of or behind a point on a wall.
- **A misplaced point**, such as a typo or a click on the wrong station. On maps, aerial photos and
  flat plans this is almost always the cause.

**Is it a problem?**
- **Pointing from the picture where the triangulation was built** (the "source"): no. Every
  position is in exactly one triangle.
- **The other direction:** it would be ambiguous. PROJ says so too: "It is highly recommended that
  triangles do not overlap each other […], otherwise which triangle will be selected is unspecified"
  ([PROJ tinshift, *Constraints on the triangulation*](https://proj.org/en/stable/operations/transformations/tinshift.html#constraints-on-the-triangulation)).

**How tinmap behaves**
- With `bidirectional: 'auto'` (the default), a link that folds gets a second Delaunay
  triangulation, built on the other picture's points, for the way back. Both directions are then
  unambiguous.
- The two directions are no longer exact inverses where the triangles fold. A position mapped
  there and back can land a little away from where it started.
- `'shared'` keeps one triangulation and exact inverses, like PROJ. It is ambiguous where the
  triangles fold.
- The editor lists the folded triangles for each pair of pictures, and says when a separate
  triangulation per direction is in use.
- **An exported TIN JSON** used with PROJ or `tinshift` is safe in its forward direction. For the
  inverse, export the pair the other way round (`b → a`).

**What to do**
- **On maps and flat pictures:** find the red triangle's corners and check the points.
- **On schematics and 3D scenes:** red triangles are expected. Add points where the picture
  changes quickly, so the folds stay small and local.

### Show positions, scale circles and GPS

```js
import { Tinmap, watchGeolocation } from '@robinini/tinmap';

const tm = new Tinmap({
  spaces: [tube, osm],
  controlPoints: points,
  circle: { radius: 400, mode: 'affine' },  // 400 m circle around the pointer, in every space
});

watchGeolocation(tm);                         // the user's position, only inside the linked area
tm.pointAtLonLat([-0.1246, 51.5085], 'search', { reveal: true });  // e.g. a search result

tm.addEventListener('position', (e) => {
  const { origin, source, coordinates, scales } = e.detail;   // coordinates per space id (internal)
});
```

`mode: 'affine'` draws the circle as a true ellipse using the local affine map at the centre
(like the walking circles on Tube maps). `'exact'` (the default) transforms the circle point
by point, which shows the piecewise distortion.

### Draw GeoJSON from one space in the others

```js
tm.addOverlay('pistes', { from: 'osm', geojson: pistes, style: { color: '#06c', width: 3 } });
```

The GeoJSON is in the data coordinates of the `from` space. Lines are densified so they bend
with the TIN. Parts outside the linked area are dropped (set `strict: false` to extrapolate).

### Warp rasters (OpenLayers)

```js
import { addWarpedLayer, addWarpedImage } from '@robinini/tinmap/ol';

addWarpedLayer(tm, tube, osm);                     // OpenStreetMap bent to fit the Tube map
addWarpedLayer(tm, tube, osm, { source: aerial }); // any tile source OpenLayers can reproject
addWarpedImage(tm, tube, osm);                     // the Tube map bent onto the street map
```

These use OpenLayers' raster reprojection with the TIN as the projection transform. Both
return `{layer, remove()}` and update when the control points change.

### Leaflet

```js
import 'leaflet/dist/leaflet.css';
import { Tinmap } from '@robinini/tinmap';
import { LeafletMapSpace, LeafletImageSpace } from '@robinini/tinmap/leaflet';

const osm = new LeafletMapSpace({ id: 'osm', target: 'map', center: [-0.12, 51.51], zoom: 12 });
const tube = new LeafletImageSpace({ id: 'tube', target: 'schematic', url: 'tube.svg', size: [2500, 1320] });
new Tinmap({ spaces: [tube, osm], controlPoints: points });
```

`LeafletImageSpace` needs the image `size` ([width, height], for SVG the viewBox size).
Raster warping is only available with OpenLayers.

### No map library

`DomSpace` puts an overlay `<svg>` over an `<img>`, an inline `<svg>` or any element.

```js
import { Tinmap } from '@robinini/tinmap';
import { DomSpace } from '@robinini/tinmap/dom';

const tube = new DomSpace({ id: 'tube', element: 'img#tube', size: [2500, 1320] });
const plan = new DomSpace({ id: 'plan', element: 'svg#plan' });
new Tinmap({ spaces: [tube, plan], controlPoints: points });
```

`element` is an element or a CSS selector. For a hand-made SVG whose places are elements with
ids, `plan.pointsFromIds('circle[id]')` returns `{id: [x, y]}` with the centre of each
element, which you can use to build the control points.

To compute without drawing anything (for example in Node), use the base `Space` class. Its
data and internal coordinates are the same:

```js
import { Tinmap, Space } from '@robinini/tinmap';

const tm = new Tinmap({
  spaces: [new Space({ id: 'photo' }), new Space({ id: 'plan' })],
  controlPoints: {
    a: { photo: [0, 0], plan: [10, 10] },
    b: { photo: [100, 0], plan: [210, 10] },
    c: { photo: [0, 100], plan: [10, 110] },
  },
});
tm.transform('photo', 'plan', [50, 50]);   // [110, 60]
```

### Add another map library

Extend `Space`. Implement `draw()`, the coordinate hooks (`fromData`/`toData`, and for maps
`fromLonLat`/`toLonLat`/`metersPerUnit` and `get geographic()`), and call `emitPointer()`
when the pointer moves. See `src/dom/DomSpace.js` for a small example.

## API summary

`new Tinmap({spaces, controlPoints, fallbackStrategy, circle, bidirectional, channel, markSource, styles})`

| | |
|---|---|
| `addSpace(space)` / `removeSpace(space)` / `getSpace(id)` | |
| `setControlPoints(points)` / `getControlPoints()` | file format `{id: {name, <spaceId>: [x, y]}}` |
| `setControlPoint(id, spaceId, coord \| null, name?)`, `removeControlPoint(id)` | editing |
| `transform(fromId, toId, coord, strict?)` | internal coordinates. `strict` means no extrapolation |
| `transformGeoJSON(fromId, toId, geojson)` | data in, internal out, densified |
| `localScale(fromId, toId, coord)`, `averageScale(fromId, toId)`, `affine(...)` | distortion |
| `pointAt(spaceId, coord, origin, {strict, radius, reveal})` | show a position everywhere |
| `pointAtData(...)`, `pointAtLonLat(lonLat, origin)` | same, in data coordinates or lon/lat |
| `addOverlay(key, {from, geojson, to, style})`, `removeOverlay(key)` | |
| `showMesh(a, b)`, `hideMeshes()` | triangles, folded ones in red |
| `getLink(a, b)` | the TIN(s) between two spaces (PROJ TIN JSON in `link.tin`) |
| `refresh()`, `dispose()` | redraw; stop listening |
| events: `position`, `change` | |

Options:
- **`fallbackStrategy`** controls what happens outside the area covered by control points:
  `'nearest_side'` (default, extrapolates), `'nearest_centroid'` or `'none'` (nothing is shown).
- **`bidirectional`**: `'auto'` (default) uses a second triangulation only when the shared one
  folds. `'shared'` gives exact inverses, like PROJ. `'separate'` always uses one triangulation
  per direction.
- **`circle`**: `{radius, mode, segments, origins, style}`, radius in metres.
- **`channel`**: a BroadcastChannel name, to share positions with other windows.
- **`markSource`**: also draw the pointer marker in the space the pointer is in.

Other exports: `tinmap` has `Space`, `watchGeolocation`, `ORIGIN_STYLES` and the GeoJSON
helpers `circleRing`, `densify`, `transformGeometry`, `transformGeoJSON`. `tinmap/ol` has
`OlSpace`, `OlMapSpace`, `OlImageSpace`, `imageSize`, `olStyle`, `addWarpedLayer`,
`addWarpedImage`, `registerWarpTransforms`. `tinmap/leaflet` has `LeafletSpace`,
`LeafletMapSpace`, `LeafletImageSpace`. `tinmap/dom` has `DomSpace`.

## Licence

BSD-2-Clause.
