# tinmap

Link positions between maps, schematics, illustrations and photos. Point at a place in
one picture and see the same place in all the others.

Pictures are linked by **control points**: the same place marked in each picture. Each
pair of pictures gets a triangulated network (TIN) built from the points they share. The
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
- **Several windows**: positions are shared between windows via BroadcastChannel.
- **Adapters**: OpenLayers, Leaflet, and plain DOM (`<img>`, inline `<svg>`) with no map library.

## Install

```
npm i tinmap ol        # or leaflet, or neither for plain DOM
```

## Use (OpenLayers)

```js
import { Tinmap, watchGeolocation } from 'tinmap';
import { OlMapSpace, OlImageSpace, addWarpedLayer } from 'tinmap/ol';

const osm = new OlMapSpace({ id: 'osm', target: 'map', center: [-0.12, 51.51], zoom: 12 });
const tube = await OlImageSpace.load({ id: 'tube', target: 'schematic', url: 'tube.svg' });

const tm = new Tinmap({
  spaces: [tube, osm],
  controlPoints: {
    bank: { name: 'Bank', osm: [-0.0886, 51.5133], tube: [640.2, 415.7] },
    // ... at least 3 shared points; more points, better fit
  },
  circle: { radius: 400, mode: 'affine' }, // metres
});

watchGeolocation(tm);                // show the user's position everywhere
addWarpedLayer(tm, tube, osm);       // OpenStreetMap bent to fit the schematic
```

Control point coordinates ("data coordinates"):

| Space | Coordinates |
|---|---|
| `OlMapSpace`, `LeafletMapSpace` | `[lon, lat]` |
| `OlImageSpace`, `LeafletImageSpace` | image pixels from the top-left corner (y down). For SVG: viewBox units |
| `DomSpace` on `<svg>` | SVG user units (viewBox) |
| `DomSpace` on `<img>` | natural pixels (pass `size` for SVG images) |

A point only needs to be in the spaces where it is visible. A photo that doesn't show a
statue simply leaves it out.

### Leaflet

```js
import { LeafletMapSpace, LeafletImageSpace } from 'tinmap/leaflet';
const osm = new LeafletMapSpace({ id: 'osm', target: 'map', center: [-0.12, 51.51], zoom: 12 });
const tube = new LeafletImageSpace({ id: 'tube', target: 'schematic', url: 'tube.svg', size: [1190.6, 878.7] });
```

### No map library

```js
import { DomSpace } from 'tinmap/dom';
const tube = new DomSpace({ id: 'tube', element: document.querySelector('img'), size: [1190.6, 878.7] });
const plan = new DomSpace({ id: 'plan', element: document.querySelector('svg') });
plan.pointsFromIds('circle[id]'); // control points from element ids, like hand-made SVGs
```

## API summary

`new Tinmap({spaces, controlPoints, fallbackStrategy, circle, bidirectional, channel, styles})`

| | |
|---|---|
| `addSpace(space)` / `removeSpace(space)` | |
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
| events: `position`, `change` | |

Options:
- **`fallbackStrategy`** controls what happens outside the area covered by control points:
  `'nearest_side'` (default, extrapolates) or `'none'` (nothing is shown).
- **`bidirectional`**: `'auto'` (default) uses a second triangulation only when the shared one
  folds. `'shared'` gives exact inverses, like PROJ. `'separate'` always uses one triangulation
  per direction.

Write your own space (e.g. for MapLibre or deck.gl) by extending `Space`. Implement
`draw()`, the coordinate hooks (`fromData`/`toData`, and for maps `fromLonLat`/`toLonLat`/`metersPerUnit`),
and call `emitPointer()`.

## Licence

BSD-2-Clause.
