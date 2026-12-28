# Changelog

Both packages, `tinshift` and `@robinini/tinmap`, are released together with the same version.

## 1.0.1 – 2026-12-28

### @robinini/tinmap
- Touch support: tapping an OpenLayers or DOM space now shows the position in the other spaces
  and keeps it there. Before, the `pointerleave` a lifted finger fires cleared it straight away
  (#3).

### Site
- Demo texts mention tapping; e2e test on an emulated phone.

## 1.0.0 – 2026-12-27

First release of the rewrite. `tinshift` 0.1.x was an earlier, OpenLayers-based implementation
with a different API.

### tinshift
- Complete port of PROJ's `+proj=tinshift` and the TIN JSON format: parser and validation,
  quadtree triangle search, fallback strategies (`none`, `nearest_side`, `nearest_centroid`),
  vertical shifts. Same results as PROJ, checked against PROJ's tests and its `cct` tool.
  [PROJ-PARALLELS.md](packages/tinshift/PROJ-PARALLELS.md) maps every function to its PROJ
  counterpart.
- Extras: last-triangle cache, indexed fallback search, batch transforms of flat arrays,
  `buildTin` from control points, `findFlippedTriangles`, local affine map and scale
  (`tinshift/affine`), a proj4js `+proj=tinshift` adapter (`tinshift/proj4`), and a CLI like
  `cct`.

### @robinini/tinmap
- Link any number of maps, images and SVGs through shared control points, in both directions
  (a separate triangulation per direction where the triangles fold).
- OpenLayers, Leaflet and plain DOM adapters; geolocation; circles drawn as they appear on each
  picture; GeoJSON overlays; positions shared between windows.
- Raster warping with OpenLayers reprojection: `addWarpedLayer` (map tiles onto a picture) and
  `addWarpedImage` (a picture onto the map), optionally clipped to the control points.

### Demo site and editor
- OpenLayers-style example pages showing their full source: London Underground, ZVV ↔
  SWISSIMAGE raster warp with before/after swipes, US Capitol (evidence-style markers), Alps from
  the ISS, ski map, Leaflet and no-map-library versions.
- Control point editor: drag and drop files, suggested positions for points not placed yet,
  folded-triangle checks, export of points, config and PROJ TIN JSON.
