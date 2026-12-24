# tinmap

Link positions between maps, schematics, images and photos using triangulated control
points (TINs). Point at a station on a street map and see it on the Tube map. Point at
a lift on a ski map and see it on the satellite view.

This is a monorepo:

| Package | Status | What |
|---|---|---|
| [`packages/tinshift`](packages/tinshift) | rewrite, tested | The engine: JS port of PROJ `+proj=tinshift`, with a proj4js adapter |
| [`packages/ol-tinmap-legacy`](packages/ol-tinmap-legacy) | original 2024 code | OpenLayers UI (Spaces, Pointers, Markers). It will be rebuilt on the new engine |

## Development

```
npm install
npm test
```

The engine's tests compare results with PROJ's `cct` tool when it is installed
(`apt install proj-bin`).

## Licence

BSD-2-Clause. The tinshift package includes code ported from PROJ (MIT); see its README.
