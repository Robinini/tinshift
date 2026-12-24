/**
 * @module tinmap/core/geolocation
 *
 * Feed the browser's Geolocation API into a Tinmap: the user's position is
 * shown in every space (only inside the area covered by control points), with
 * a circle for the reported accuracy.
 */

/**
 * @typedef {Object} GeolocationHandle
 * @property {function(): void} stop Stop watching and remove the markers.
 */

/**
 * @param {import('./Tinmap.js').Tinmap} tinmap
 * @param {Object} [options]
 * @param {boolean} [options.showAccuracy=true] Draw the accuracy circle.
 * @param {boolean} [options.reveal=false] Pan spaces to show the position.
 * @param {function(GeolocationPositionError): void} [options.onError]
 * @param {function(GeolocationPosition, boolean): void} [options.onPosition]
 *     Called with the position and whether it is inside the linked area.
 * @param {Geolocation} [options.geolocation=navigator.geolocation] (for tests)
 * @return {GeolocationHandle}
 */
export function watchGeolocation(tinmap, options = {}) {
  const geo = options.geolocation ?? (typeof navigator !== 'undefined' ? navigator.geolocation : undefined);
  if (!geo) {
    options.onError?.(/** @type {*} */ ({ code: 0, message: 'Geolocation is not available' }));
    return { stop() {} };
  }
  const id = geo.watchPosition(
    (pos) => {
      const lonLat = [pos.coords.longitude, pos.coords.latitude];
      tinmap.pointAtLonLat(lonLat, 'geolocation', {
        strict: true,
        radius: options.showAccuracy === false ? 0 : pos.coords.accuracy,
        reveal: options.reveal,
      });
      const g = tinmap.spaces.find((s) => s.geographic);
      const inside =
        !!g && tinmap.spaces.some((s) => s !== g && tinmap.transform(g.id, s.id, /** @type {*} */ (g.fromLonLat(lonLat)), true));
      options.onPosition?.(pos, inside);
    },
    (err) => options.onError?.(err),
    { enableHighAccuracy: true, maximumAge: 10000 },
  );
  return {
    stop() {
      geo.clearWatch(id);
      tinmap.pointAt('', null, 'geolocation');
    },
  };
}
