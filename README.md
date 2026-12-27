# tinshift

A JavaScript port of PROJ's [`+proj=tinshift`](https://proj.org/en/stable/operations/transformations/tinshift.html),
and **tinmap**, built on it. Demos: https://robinini.github.io/tinshift/

tinmap links positions between maps, schematics, illustrations and photos. Point at a station on the
Tube map and see it on the street map. Point at a lift on a painted piste map and see it on the
real terrain. Point at a window in one photo of a building and see it in photos taken from
other angles.

## Install

```
npm i tinshift                  # the engine: PROJ tinshift in JavaScript
npm i @robinini/tinmap ol       # linking maps and pictures (with OpenLayers; or leaflet, or neither)
```

[![npm tinshift](https://img.shields.io/npm/v/tinshift?label=tinshift)](https://www.npmjs.com/package/tinshift)
[![npm @robinini/tinmap](https://img.shields.io/npm/v/@robinini/tinmap?label=%40robinini%2Ftinmap)](https://www.npmjs.com/package/@robinini/tinmap)

Both packages are released together with the same version number, following
[semver](https://semver.org). Changes are listed in [CHANGELOG.md](CHANGELOG.md), and each
release is a [GitHub release](https://github.com/Robinini/tinshift/releases) (tag `vX.Y.Z`). The
demo site always shows the latest release; its version is in the top bar.

## Packages

| Package | What |
|---|---|
| [`packages/tinshift`](packages/tinshift) (npm `tinshift`) | The engine: a JS port of PROJ's `+proj=tinshift` (TIN transformation) with no dependencies. Checked against PROJ itself. Includes a proj4js adapter |
| [`packages/tinmap`](packages/tinmap) (npm `@robinini/tinmap`) | Linking views: core with no map library, plus OpenLayers, Leaflet and plain DOM adapters. Geolocation, scale ellipses, overlays |
| [`site`](site) | Demo site (GitHub Pages) and the control point editor |

## Examples

`npm run dev`, then open http://localhost:5173/. The examples are written like the
[OpenLayers examples](https://openlayers.org/en/latest/examples/): each page shows the example and,
below it, its full `main.js`, a standalone `index.html` and a `package.json`.

- **London Underground ↔ OpenStreetMap**: both directions, 5 minutes walk circle (ellipse or exact
  shape), station search, GPS position
- **Raster warp: SWISSIMAGE ↔ ZVV network map**: swisstopo aerial imagery bent to fit the Zürich
  transport network map, and the map bent onto the imagery (OpenLayers raster reprojection,
  `addWarpedLayer` / `addWarpedImage`)
- **US Capitol**: five pictures side by side, no map library; a spot is marked only in the
  pictures that show it
- **The Alps from the ISS** ↔ OpenStreetMap, with OpenStreetMap warped onto the photo
- **Ski map** (Grüsch-Danusa) ↔ OpenStreetMap, with lifts and pistes drawn onto the painting
- **Leaflet** and **no map library** versions of London
- **Control point editor** (`editor.html`): drop pictures, `config.json` or `points.json` onto the
  page, click matching points, check the triangles, export points or PROJ TIN JSON

All examples use OpenLayers unless noted.

### Adding an example

1. Put the data in `site/public/demos/<id>/` (pictures, `points.json`, `LICENSE.md`), see
   [`site/DEMO-DATA.md`](site/DEMO-DATA.md). Make the control points with the editor.
2. Write `site/examples/<id>.html`: a `<title>`, `<meta name="description">`, `<meta name="tags">`,
   an optional `<style>`, `<meta name="triangles-help" content="off">` to leave out the red-triangle note, the markup and `<script type="module" src="./<id>.js">`. Nothing else:
   the site frame and the source listing are added at build time by `site/build/examples.js`.
3. Write `site/examples/<id>.js` as you would in your own project (plain OpenLayers plus tinmap).
   It is shown exactly as written.
4. Add a card to `site/public/demos/index.json`.

The page links to the editor with its data ("Edit points") when `site/public/demos/<id>/config.json`
exists. Use `<meta name="demo" content="<folder>">` if the example uses another demo's data.

`demo.html?d=<id>` still shows any demo folder straight from its `config.json` (as exported by the
editor), without code.

Publishing: the `Demo site` workflow builds and deploys to GitHub Pages when a GitHub release is
published (or by hand, "Run workflow"). It needs Settings → Pages → Source: GitHub Actions, and the
`github-pages` environment must allow tags `v*`. Each demo folder lists the licences of its data.

## Development

```
npm install
npm test            # unit tests (tinshift is compared with PROJ's cct if installed: apt install proj-bin)
npm run test:e2e    # browser tests of the demo site (Playwright)
npm run dev         # demo site with live reload
npm run build       # site/dist
```

## Releasing

1. Set the same version in `packages/tinshift/package.json`, `packages/tinmap/package.json` (and
   its `tinshift` dependency) and `site/package.json`; add a section to `CHANGELOG.md`.
2. `npm test && npm run test:e2e`, then merge to `main`.
3. Publish to npm: `npm publish -w packages/tinshift -w packages/tinmap`.
4. Tag and release: `git tag vX.Y.Z && git push origin vX.Y.Z`, then
   `gh release create vX.Y.Z --notes-from-tag` (or with the changelog section). Publishing the
   release deploys the demo site.

## Licence

BSD-2-Clause. `packages/tinshift` includes code ported from PROJ (MIT), see its README.

## Demo pictures and data: sources and copyright

The pictures and data in `site/public/demos/` are **not** covered by the licence above. Each
demo folder has a `LICENSE.md` with full details.

| Demo | Source | Retrieved | Licence |
|---|---|---|---|
| Ski | Piste map ("Pistenplan") of Grüsch-Danusa, https://www.gruesch-danusa.ch/public/assets/Gruesch-Danusa-Pistenplan-49-3000x3000-80.jpg | 25 Dec 2026 | **© Grüsch-Danusa, all rights reserved.** Not openly licensed. Shown only as an example, with a link to [gruesch-danusa.ch](https://www.gruesch-danusa.ch); it will be removed or replaced on request. |
| London | Tube map "London Underground Overground DLR Crossrail map.svg", Sameboat and Wikimedians, Wikimedia Commons | 25 Dec 2026 | CC BY-SA 4.0 |
| Capitol | Five pictures from Wikimedia Commons: Ron Cogswell (2016), Tyler Merbler (2021); Thomas U. Walter's dome elevation (1859) and the dome under construction (1860), Architect of the Capitol | 25 Dec 2026 | CC BY 2.0, public domain |
| Alps | "ISS-57 Swiss Alps mountain range, Europe", NASA, ISS Expedition 57, Wikimedia Commons | 25 Dec 2026 | Public domain |
| ZVV | ZVV network map (PDF), Zürcher Verkehrsverbund, see `site/public/demos/zvv/LICENSE.md` | 27 Dec 2026 | **© ZVV, all rights reserved.** Not openly licensed. Shown only as an example, with a link to the original PDF; it will be removed or replaced on request. |
| SWISSIMAGE | Aerial imagery, swisstopo, loaded live from the WMTS (not stored in the repo) | – | © swisstopo, free use with attribution (OGD) |
| Maps and overlays | OpenStreetMap data (stations, pistes, lifts, places), via the Overpass API | 25 Dec 2026 | © OpenStreetMap contributors, ODbL 1.0 |
